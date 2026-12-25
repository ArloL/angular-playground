"""scripts/deploy.py without a server. Run: python3 scripts/test/test_deploy.py"""

import base64
import contextlib
import ftplib
import importlib.util
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().parent.parent / "deploy.py"
SECRETS = {"APEZZI_SITE_URL": "https://secret.example.org", "APEZZI_FTP_HOST": "ftp.secret.example.org",
           "APEZZI_FTP_DIRECTORY": "sub", "APEZZI_FTP_USER": "u", "APEZZI_FTP_PASSWORD": "p",
           "APEZZI_DATABASE_DSN": "mysql:host=secret", "APEZZI_DATABASE_USER": "du", "APEZZI_DATABASE_PASSWORD": "dp"}


def config(data):
    return json.loads(base64.b64decode(re.search(rb"base64_decode\('([^']+)'", data)[1]))


def site(path, headers=None):
    """A site that keeps config.php from browsers and answers a pull."""
    if path.startswith("config.php"):
        raise answer(403)
    return b'{"records": []}'


def answer(status):
    return urllib.error.HTTPError("https://secret.example.org", status, "", {}, None)


class DeployTests(unittest.TestCase):
    def setUp(self):
        sys.dont_write_bytecode = True
        for patch in (mock.patch.dict(os.environ, SECRETS), mock.patch("time.sleep")):
            patch.start()
            self.addCleanup(patch.stop)
        spec = importlib.util.spec_from_file_location("deploy", SCRIPT)
        self.deploy = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.deploy)
        self.out = io.StringIO()

    def main(self, get, verify=None, folder=lambda content: content, files=(), live=None):
        """main() on a site of `files`, with the names it uploads."""
        with tempfile.TemporaryDirectory() as tmp:
            for name in (".htaccess", "sync.php", "index.html", "ngsw-worker.js", "ngsw.json", *files):
                Path(tmp, name).write_text(name)
            Path(tmp, "version.json").write_text(json.dumps({"version": "1.0.2", "files": {f: "new" for f in files}}))
            uploaded, self.data, self.checked, self.steps = [], [], {}, []
            self.deploy.time.sleep.side_effect = lambda seconds: self.steps.append(seconds)

            def upload(_, data, name):
                if name.startswith("deploy-check-"):
                    self.checked[name] = data
                else:
                    uploaded.append(name)
                    self.steps.append(name)
                    self.data.append(data)

            def fetch(path, headers=None):
                return folder(self.checked[path]) if path in self.checked else get(path, headers)
            with mock.patch.object(self.deploy.Uploader, "upload", upload), \
                    mock.patch.object(self.deploy.Uploader, "delete", lambda _, name: self.checked.pop(name)), \
                    mock.patch.object(self.deploy, "live_site", return_value=live or {}), \
                    mock.patch.object(self.deploy, "get", side_effect=fetch), \
                    mock.patch.object(self.deploy, "verify", verify or mock.Mock()), \
                    mock.patch.object(sys, "argv", ["deploy.py", tmp]), contextlib.redirect_stdout(self.out):
                try:
                    self.deploy.main()
                except SystemExit as error:
                    return uploaded, str(error)
        return uploaded, None

    def test_config_php_goes_up_once_it_is_protected(self):
        uploaded, error = self.main(site)
        self.assertIsNone(error)
        self.assertEqual(uploaded, [".htaccess", "config.php", "sync.php", "config.php", "index.html", "ngsw-worker.js", "ngsw.json", "version.json"])
        self.assertNotIn("secret", self.out.getvalue())
        self.assertEqual(self.checked, {}, "the test file stays")

    def test_new_names_go_first_and_what_announces_them_last(self):
        uploaded, error = self.main(site, files=("a.js", "chunk-new.js", "favicon.ico", "ngsw.json"),
                                    live={"version": "1.0.1", "files": {"a.js": "old", "favicon.ico": "new", "chunk-old.js": "x"}})
        self.assertIsNone(error)
        self.assertEqual(uploaded[4:], ["chunk-new.js", "a.js", "index.html", "ngsw-worker.js", "ngsw.json", "version.json"])

    def test_nothing_relies_on_a_new_config_php_while_php_may_serve_the_old_one(self):
        self.main(site)
        self.assertEqual(self.steps[:6], [".htaccess", "config.php", 3, "sync.php", "config.php", 3])

    def test_leaves_a_newer_site_alone(self):
        self.assertEqual(self.main(site, live={"version": "1.0.10"}), ([], None))
        self.assertIn("newer than 1.0.2", self.out.getvalue())

    def test_touches_nothing_unless_the_folder_is_the_sites(self):
        for name, folder in {"missing": lambda _: (_ for _ in ()).throw(answer(404)), "another page": lambda _: b"start page"}.items():
            with self.subTest(name):
                uploaded, error = self.main(site, folder=folder)
                self.assertEqual((uploaded, self.checked), ([], {}))
                self.assertIn("folder", error)

    def test_a_test_file_that_stays_does_not_fail_the_deploy(self):
        up = self.deploy.Uploader()
        up.ftp = mock.Mock()
        up.ftp.delete.side_effect = EOFError
        with contextlib.redirect_stdout(self.out):
            up.delete("deploy-check-x.txt")
        self.assertIn("could not delete deploy-check-x.txt", self.out.getvalue())

    def test_the_schema_is_there_for_the_deploys_own_token_only_until_it_ran(self):
        asked = []
        self.main(lambda path, headers=None: asked.append((path, headers)) or site(path, headers))
        during, after = config(self.data[1]), config(self.data[3])
        self.assertEqual(during["schema"]["sql"], (SCRIPT.parent.parent / "server/schema.sql").read_text())
        token = base64.urlsafe_b64decode(asked[-1][1]["Authorization"].removeprefix("Bearer ") + "=")
        self.assertEqual(during["schema"]["hash"], self.deploy.hashlib.sha256(token).hexdigest())
        del during["schema"]
        self.assertEqual(after, during)

    def test_the_schema_goes_and_nothing_follows_if_it_failed(self):
        uploaded, error = self.main(lambda path, headers=None: site(path) if path.startswith("config.php") else (_ for _ in ()).throw(answer(500)))
        self.assertEqual(uploaded, [".htaccess", "config.php", "sync.php", "config.php"])
        self.assertNotIn("schema", config(self.data[3]))
        self.assertIn("HTTPError 500", error)

    def test_sends_no_secret_unless_config_php_is_protected(self):
        for name, get in {"served": lambda *_: b"", "missing": lambda *_: (_ for _ in ()).throw(answer(404)),
                          "unfinished one served": lambda path, *_: b"" if path == "config.php.new" else (_ for _ in ()).throw(answer(403))}.items():
            with self.subTest(name):
                uploaded, error = self.main(get)
                self.assertEqual(uploaded, [".htaccess"])
                self.assertIn("config.php", error)

    def test_a_file_replaces_the_live_one_only_when_complete(self):
        up, broken, working = self.deploy.Uploader(), mock.Mock(), mock.Mock()
        broken.storbinary.side_effect = EOFError
        connections = [broken, working]
        up.connect = lambda: setattr(up, "ftp", connections.pop(0))
        with contextlib.redirect_stdout(self.out):
            up.upload(b"x", "sync/app.js")
        broken.rename.assert_not_called()
        self.assertEqual(working.mock_calls[-2:], [mock.call.storbinary("STOR sync/app.js.new", mock.ANY),
                                                   mock.call.rename("sync/app.js.new", "sync/app.js")])

    def test_uploads_into_the_directory(self):
        with mock.patch.object(self.deploy, "FTPS") as ftps:
            self.deploy.Uploader().connect()
        ftps.return_value.cwd.assert_called_once_with("sub")

    def test_errors_name_no_host(self):
        for error in (OSError("certificate is not valid for 'secret.example.org'"), ftplib.error_perm("530 User secret")):
            up = self.deploy.Uploader()
            up.connect = mock.Mock(side_effect=error)
            with self.subTest(error), contextlib.redirect_stdout(self.out), self.assertRaises(SystemExit) as raised:
                up.upload(b"x", "sync.php")
            self.assertNotIn("secret", str(raised.exception) + self.out.getvalue())

    def test_refuses_to_start_without_its_secrets(self):
        p = subprocess.run([sys.executable, str(SCRIPT), "nowhere"], env={"PATH": os.environ["PATH"]},
                           capture_output=True, text=True, timeout=30)
        self.assertEqual(p.stderr.strip(), "not set: " + ", ".join(SECRETS))


if __name__ == "__main__":
    unittest.main()
