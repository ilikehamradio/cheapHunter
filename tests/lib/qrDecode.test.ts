// Reading the pairing QR code from a photo. happy-dom has no real canvas or image decoding, so those are stubbed
// with the pixels of a real QR code (tests/helpers/qrFixture.ts, fake data).
import { parsePairing, readPairingInput } from '../../src/lib/forecastServer';
import { decodeQrImage, scanQrWithCamera } from '../../src/lib/qrDecode';
import { QR_ROWS, QR_TEXT, SETUP_QR_ROWS, SETUP_QR_TEXT } from '../helpers/qrFixture';

const camera = vi.hoisted(() => ({ takePhoto: vi.fn(), chooseFromGallery: vi.fn() }));
vi.mock('@capacitor/camera', () => ({ Camera: camera, MediaTypeSelection: { Photo: 'photo' } }));

/** The fixture drawn k pixels per module, as RGBA. */
function qrPixels(k: number, rows = QR_ROWS) {
  const n = rows.length * k;
  const data = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const v = rows[Math.floor(y / k)][Math.floor(x / k)] === '1' ? 0 : 255;
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  return { data, width: n, height: n };
}

let image: { data: Uint8ClampedArray; width: number; height: number };
const drawn: number[] = [];
const origCreate = document.createElement.bind(document);

beforeEach(() => {
  image = qrPixels(6);
  drawn.length = 0;
  delete (globalThis as any).BarcodeDetector;
  (globalThis as any).createImageBitmap = vi.fn(async () => ({ width: image.width, height: image.height }));
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag !== 'canvas') return origCreate(tag);
    const c: any = { width: 0, height: 0 };
    // pixels are drawn 1:1 (the stub image is already small): what matters is that the canvas size is asked for
    c.getContext = () => ({ drawImage: () => drawn.push(c.width), getImageData: () => image });
    return c;
  }) as any);
  camera.takePhoto.mockReset();
  camera.chooseFromGallery.mockReset();
  (globalThis as any).fetch = vi.fn(async () => ({ blob: async () => new Blob(['photo']) }));
});
afterEach(() => vi.restoreAllMocks());

describe('decodeQrImage', () => {
  test('jsQR reads a real QR code, and the text is valid pairing data', async () => {
    const text = await decodeQrImage(new Blob(['x']));
    expect(text).toBe(QR_TEXT);
    expect(parsePairing(text!)).toMatchObject({ url: 'https://forecast.example.com', token: 'test-token', role: 'share' });
  });

  test("a server's first-run setup QR code is read as a setup link, not pairing data", async () => {
    image = qrPixels(6, SETUP_QR_ROWS);
    const text = await decodeQrImage(new Blob(['x']));
    expect(text).toBe(SETUP_QR_TEXT);
    expect(readPairingInput(text!)).toEqual({ kind: 'setup', link: { url: SETUP_QR_TEXT, host: 'forecast.example.com', code: 'ABC-DEF-GHJ', http: false } });
    expect(() => parsePairing(text!)).toThrow(/isn't a CheapHunter Forecast pairing code/);
  });

  test('a photo with no code: null, after trying a few sizes', async () => {
    image = qrPixels(6, QR_ROWS.map((r) => '0'.repeat(r.length)));
    expect(await decodeQrImage(new Blob(['x']))).toBeNull();
    expect(drawn).toHaveLength(3);
  });

  test("the browser's BarcodeDetector is used when it can read QR codes", async () => {
    const detect = vi.fn(async () => [{ rawValue: 'from-native' }]);
    (globalThis as any).BarcodeDetector = Object.assign(vi.fn(function (this: any) { this.detect = detect; }), {
      getSupportedFormats: async () => ['qr_code'],
    });
    expect(await decodeQrImage(new Blob(['x']))).toBe('from-native');
    expect(drawn).toHaveLength(0);
  });

  test('the phone app never calls BarcodeDetector (it crashes Android WebViews without Google Play services)', async () => {
    const { Capacitor } = await import('@capacitor/core');
    const native = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const ctor = vi.fn();
    (globalThis as any).BarcodeDetector = Object.assign(ctor, { getSupportedFormats: vi.fn(async () => ['qr_code']) });
    try {
      expect(await decodeQrImage(new Blob(['x']))).toBe(QR_TEXT);
      expect(ctor).not.toHaveBeenCalled();
      expect((globalThis as any).BarcodeDetector.getSupportedFormats).not.toHaveBeenCalled();
    } finally {
      native.mockRestore();
    }
  });

  test('a BarcodeDetector without QR support falls back to jsQR', async () => {
    (globalThis as any).BarcodeDetector = Object.assign(vi.fn(), { getSupportedFormats: async () => ['ean_13'] });
    expect(await decodeQrImage(new Blob(['x']))).toBe(QR_TEXT);
  });

  test('a BarcodeDetector that fails falls back to jsQR', async () => {
    (globalThis as any).BarcodeDetector = vi.fn(function (this: any) {
      this.detect = async () => {
        throw new Error('nope');
      };
    });
    expect(await decodeQrImage(new Blob(['x']))).toBe(QR_TEXT);
  });
});

describe('scanQrWithCamera', () => {
  test('takes a photo and reads it', async () => {
    camera.takePhoto.mockResolvedValue({ webPath: 'blob:photo' });
    expect(await scanQrWithCamera()).toBe(QR_TEXT);
    expect(fetch).toHaveBeenCalledWith('blob:photo');
  });

  test('or picks one from the gallery', async () => {
    camera.chooseFromGallery.mockResolvedValue({ results: [{ webPath: 'blob:pick' }] });
    expect(await scanQrWithCamera('gallery')).toBe(QR_TEXT);
  });

  test('cancelled: null, no error', async () => {
    camera.takePhoto.mockRejectedValue(new Error('User cancelled photos app'));
    expect(await scanQrWithCamera()).toBeNull();
    camera.chooseFromGallery.mockResolvedValue({ results: [] });
    expect(await scanQrWithCamera('gallery')).toBeNull();
  });

  test('no code in the photo: a helpful error', async () => {
    camera.takePhoto.mockResolvedValue({ webPath: 'blob:photo' });
    image = qrPixels(6, QR_ROWS.map((r) => '0'.repeat(r.length)));
    await expect(scanQrWithCamera()).rejects.toThrow(/No QR code found/);
  });

  test('camera errors other than cancel are passed on', async () => {
    camera.takePhoto.mockRejectedValue(new Error('Permission denied'));
    await expect(scanQrWithCamera()).rejects.toThrow(/Permission denied/);
  });
});
