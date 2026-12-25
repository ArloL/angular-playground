import { exportFile } from './export-file';

describe('exportFile', () => {
  const file = new File(['{}'], 'apezzi.json', { type: 'application/json' });
  let click: ReturnType<typeof vi.spyOn>;

  function stubSharing(share: () => Promise<void>, canShare = true) {
    Object.assign(navigator, { share, canShare: () => canShare });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.assign(navigator, { share: undefined, canShare: undefined });
  });

  it('uses the share sheet', async () => {
    const share = vi.fn(() => Promise.resolve());
    stubSharing(share);
    await exportFile(file);
    expect(share).toHaveBeenCalledWith({ files: [file] });
    expect(click).not.toHaveBeenCalled();
  });

  it('downloads without a share sheet', async () => {
    await exportFile(file);
    expect(click).toHaveBeenCalledOnce();
  });

  it('downloads when the share sheet refuses the type', async () => {
    stubSharing(() =>
      Promise.reject(new DOMException('denied', 'NotAllowedError')),
    );
    await exportFile(file);
    expect(click).toHaveBeenCalledOnce();
  });

  it('does nothing more when the sheet is closed', async () => {
    stubSharing(() => Promise.reject(new DOMException('closed', 'AbortError')));
    await exportFile(file);
    expect(click).not.toHaveBeenCalled();
  });
});
