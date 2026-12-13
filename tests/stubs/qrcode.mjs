// A stand-in for "qrcode", which the page loads from esm.sh. It returns a fake data URL
// that names the encoded text, so a test can check what the QR code would hold.
export default {
  async toDataURL(text) {
    return `data:test/qr,${encodeURIComponent(text)}`;
  },
};
