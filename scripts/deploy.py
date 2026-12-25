#!/usr/bin/env python3
"""Uploads a site from scripts/build-site.sh over FTPS: scripts/deploy.py SITE

Takes everything from the APEZZI_* variables below, in CI from the production environment. The logs
are public: output names no host, user or error text that may contain one. breezy's scripts/deploy.py
works the same way; keep the two alike. Only files whose hash differs from the live version.json go
up, those with a new name before those that replace a live one; the files that announce a new version
go last, so Angular's service worker never sees a version whose files are not there yet. Files only
older versions use stay, for pages still open. Every command times out, and a file that fails is
retried on a new connection. A site older than the live one is left alone, as two pushes' deploys may
come in either order.

The deploy account is an additional FTP user on netcup's Plesk: FTPS only, no SSH or SFTP. SSH is
only for the plan's main system user. PHP's open_basedir is the web root, so config.php
sits next to sync.php rather than above it.
"""

import base64
import ftplib
import hashlib
import io
import json
import os
import re
import ssl
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

VARIABLES = ["APEZZI_SITE_URL", "APEZZI_FTP_HOST", "APEZZI_FTP_DIRECTORY", "APEZZI_FTP_USER", "APEZZI_FTP_PASSWORD",
             "APEZZI_DATABASE_DSN", "APEZZI_DATABASE_USER", "APEZZI_DATABASE_PASSWORD"]
SITE_URL = os.environ.get("APEZZI_SITE_URL", "")
SCHEMA = Path(__file__).resolve().parent.parent / "server/schema.sql"
# ngsw.json names the version whose files the service worker fetches
LAST = ["index.html", "ngsw-worker.js", "ngsw.json", "version.json"]
TIMEOUT = 30
ATTEMPTS = 4


def describe(error):
    """The error's type and, for a refusal by the FTP or web server, its code."""
    code = re.match(r"\d{3}\b", str(error)) if isinstance(error, ftplib.Error) else None
    code = code.group() if code else getattr(error, "code", "")
    # urllib wraps what went wrong, such as a timeout
    reason = getattr(error, "reason", None)
    return f"{type(reason if isinstance(reason, Exception) else error).__name__} {code}".strip()


class FTPS(ftplib.FTP_TLS):
    """ProFTPD expects data connections to reuse the control connection's TLS session; without it
    some transfers hang."""

    def __init__(self, host):
        # Python's default for FTP checks no certificate
        self.verifying = ssl.create_default_context()
        super().__init__(host, timeout=TIMEOUT, context=self.verifying)

    def ntransfercmd(self, cmd, rest=None):
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        if self._prot_p:
            conn = self.verifying.wrap_socket(conn, server_hostname=self.host, session=self.sock.session)
        return conn, size


class Uploader:
    def __init__(self):
        self.ftp = None
        self.phase = ""
        self.dirs = set()

    def connect(self):
        self.close()
        self.phase = "connect"
        self.ftp = FTPS(os.environ["APEZZI_FTP_HOST"])
        self.phase = "login"
        self.ftp.login(os.environ["APEZZI_FTP_USER"], os.environ["APEZZI_FTP_PASSWORD"])
        self.phase = "prot_p"
        self.ftp.prot_p()
        self.phase = "cwd"
        self.ftp.cwd(os.environ["APEZZI_FTP_DIRECTORY"])
        self.dirs = set()

    def close(self):
        if self.ftp:
            try:
                self.ftp.close()
            except OSError:
                pass
            self.ftp = None

    def makedirs(self, path):
        parts = path.split("/")[:-1]
        for i in range(1, len(parts) + 1):
            d = "/".join(parts[:i])
            if d in self.dirs:
                continue
            try:
                self.ftp.mkd(d)
            except ftplib.error_perm:
                pass  # already there
            self.dirs.add(d)

    def upload(self, data, remote):
        """Under another name first: half a PHP file can answer 200 without having done anything."""
        for attempt in range(1, ATTEMPTS + 1):
            start = time.monotonic()
            try:
                if not self.ftp:
                    self.connect()
                self.phase = "mkd"
                self.makedirs(remote)
                self.phase = "STOR"
                self.ftp.storbinary(f"STOR {remote}.new", io.BytesIO(data))
                self.phase = "rename"
                self.ftp.rename(f"{remote}.new", remote)
                print("uploaded", remote, flush=True)
                return
            except (OSError, EOFError, ftplib.Error) as error:
                # which step hung, as "timed out" alone could not tell a host refusing connections from a stalled transfer
                error = f"{describe(error)} in {self.phase} after {time.monotonic() - start:.1f} s"
                self.close()
                if attempt == ATTEMPTS:
                    raise SystemExit(f"could not upload {remote}: {error}")
                print(f"retrying {remote} after: {error}", flush=True)
                time.sleep(2 * attempt)

    def delete(self, remote):
        try:
            self.ftp.delete(remote)
        except (OSError, EOFError, ftplib.Error) as error:
            self.close()
            print(f"could not delete {remote}: {describe(error)}", flush=True)


def check_folder(up):
    """The FTP user and folder may lead to another site, whose files the deploy would overwrite."""
    name, content = f"deploy-check-{os.urandom(16).hex()}.txt", os.urandom(16).hex().encode()
    up.upload(content, name)
    try:
        check("the folder is not the site's", lambda: None if get(name) == content else "it serves something else")
    finally:
        up.delete(name)


def live_site():
    """The live version.json, or {} when there is none to read."""
    try:
        with urllib.request.urlopen(f"{SITE_URL}/version.json?t={int(time.time())}", timeout=20) as r:
            return json.load(r)
    except (OSError, ValueError):
        return {}


def older(version, live):
    """Whether `version`, as 1.0.156, came before `live`; a site built by hand, as local-c60e6af, never did."""
    a, b = (re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", v or "") for v in (version, live))
    return bool(a and b) and tuple(map(int, a.groups())) < tuple(map(int, b.groups()))


def config_php(schema=None):
    details = json.dumps({"dsn": os.environ["APEZZI_DATABASE_DSN"], "user": os.environ["APEZZI_DATABASE_USER"],
                          "password": os.environ["APEZZI_DATABASE_PASSWORD"], **({"schema": schema} if schema else {})})
    encoded = base64.b64encode(details.encode()).decode()
    return f"<?php return json_decode(base64_decode('{encoded}'), true);\n".encode()


def get(path, headers=None):
    url = f"{SITE_URL}/{path}{'&' if '?' in path else '?'}t={time.time_ns()}"
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=TIMEOUT) as r:
        return r.read()


def check(what, test):
    for attempt in range(ATTEMPTS):
        try:
            problem = test()
        except OSError as e:
            problem = describe(e)
        if not problem:
            return
        time.sleep(3 * (attempt + 1))
    sys.exit(f"check failed: {what}: {problem}")


def check_config_is_protected():
    """Apache answers 403 even while the file is missing, so this can come before any secret goes up."""

    def forbidden(name):
        try:
            get(name)
            return "it is served"
        except urllib.error.HTTPError as e:
            return None if e.code == 403 else f"it answered {e.code}"
    for name in ("config.php", "config.php.new"):
        check(f"{name} is not kept from browsers", lambda: forbidden(name))


def pull(token):
    """What sync.php answers for a space nobody has, which writes nothing."""
    space, token = (base64.urlsafe_b64encode(b).decode().rstrip("=") for b in (os.urandom(16), token))
    return json.loads(get(f"sync.php?space={space}", {"Authorization": f"Bearer {token}"}))


def upload_config(up, schema=None):
    up.upload(config_php(schema), "config.php")
    # PHP's opcache serves the file before it for 2 s, with which wrong details would pass the checks
    time.sleep(3)


def create_missing_tables(up, site):
    """Has sync.php run schema.sql, as nothing but PHP reaches the database, for a token that config.php names meanwhile."""
    token = os.urandom(32)
    schema = {"hash": hashlib.sha256(token).hexdigest(), "sql": SCHEMA.read_text()}
    try:
        upload_config(up, schema)
        up.upload((site / "sync.php").read_bytes(), "sync.php")
        check("sync.php does not create the missing tables", lambda: None if pull(token).get("records") == [] else "its answer has records")
    finally:
        upload_config(up)


def verify(version, files):
    """What browsers get now: the new version.json, each file uploaded as built, and sync.php answering a pull from its
    database for a space nobody has, which writes nothing. A deploy that broke the site fails here, not for its users;
    each check is tried a few times, as one request may fail on the way."""

    def live_version():
        live = json.loads(get("version.json"))["version"]
        return None if live == version["version"] else f"it names {live}"

    check("version.json is not the new one", live_version)
    for f in files:
        check(f"{f} is not as built", lambda f=f: None if hashlib.sha256(get(f)).hexdigest() == version["files"][f] else "its hash differs")
    check("sync.php does not answer a pull", lambda: None if pull(os.urandom(32)).get("records") == [] else "its answer has records")


def main():
    missing = [name for name in VARIABLES if not os.environ.get(name)]
    if missing:
        sys.exit("not set: " + ", ".join(missing))
    site = Path(sys.argv[1])
    version = json.loads((site / "version.json").read_text())
    site_now = live_site()
    if older(version["version"], site_now.get("version")):
        print(f"::notice::the site has {site_now['version']} already, newer than {version['version']}: not deployed")
        return
    live = site_now.get("files", {})
    changed = [f for f, h in sorted(version["files"].items()) if live.get(f) != h and f not in LAST]
    # a page of the live version may still load the files it knows, so those are replaced after the new ones are there
    changed.sort(key=lambda f: f in live)
    started = time.time()
    up = Uploader()
    check_folder(up)
    # the database's details sit next to sync.php, after the .htaccess that keeps them from browsers
    up.upload((site / ".htaccess").read_bytes(), ".htaccess")
    check_config_is_protected()
    create_missing_tables(up, site)
    for f in changed + LAST:
        up.upload((site / f).read_bytes(), f)
    up.close()
    verify(version, changed + [f for f in LAST if f in version["files"]])
    print(f"deployed {version['version']}: {len(changed)} changed files in {time.time() - started:.1f}s, checked")


if __name__ == "__main__":
    main()
