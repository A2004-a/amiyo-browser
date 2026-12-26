/**
 * AMIYO Capture Controller — Full & Viewport Web Capture and Screenshot Tool.
 */

const { BrowserWindow, dialog, clipboard, nativeImage, ClipboardItem } = require('electron');
const fs = require('fs');

class CaptureController {
  async captureViewport(webContents) {
    if (!webContents || webContents.isDestroyed()) {
      return { success: false, error: 'WebContents unavailable' };
    }

    try {
      const image = await webContents.capturePage();
      // JPEG is several times faster to make than PNG, and popovers wait for this
      const dataUrl = `data:image/jpeg;base64,${image.toJPEG(90).toString('base64')}`;

      return {
        success: true,
        dataUrl,
        size: image.getSize()
      };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  // Everything on the page, including the part you would have to scroll to
  async captureFull(webContents) {
    const dbg = webContents.debugger;
    const ours = !dbg.isAttached();
    if (ours) dbg.attach('1.3');
    try {
      const { cssContentSize: size } = await dbg.sendCommand('Page.getLayoutMetrics');
      const clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.min(Math.ceil(size.height), 16000), scale: 1 };
      const { data } = await dbg.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
      return nativeImage.createFromBuffer(Buffer.from(data, 'base64'));
    } finally {
      if (ours && dbg.isAttached()) dbg.detach();
    }
  }

  async takeShot(webContents, full = false) {
    this.shot = null;
    if (!webContents || webContents.isDestroyed()) return { success: false, error: 'Page not available' };
    try {
      const image = full && !BrowserWindow.getAllWindows().some(w => w.webContents === webContents) ? await this.captureFull(webContents) : await webContents.capturePage();
      if (image.isEmpty()) return { success: false, error: 'Empty picture' };
      this.shot = { id: webContents.id, image };
      return { success: true, dataUrl: `data:image/jpeg;base64,${image.toJPEG(85).toString('base64')}`, size: image.getSize() };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  async imageOf(webContents) {
    return this.shot && this.shot.id === webContents.id ? this.shot.image : webContents.capturePage();
  }

  async copyToClipboard(webContents) {
    if (!webContents || webContents.isDestroyed()) return false;
    try {
      const png = (await this.imageOf(webContents)).toPNG();
      await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
      return true;
    } catch (e) {
      console.error('Could not copy the screenshot:', e.message);
      return false;
    }
  }

  async saveToFile(browserWindow, webContents, defaultFilename = 'aether-capture.png') {
    if (!webContents || webContents.isDestroyed()) return false;
    try {
      const image = await this.imageOf(webContents);
      const { canceled, filePath } = await dialog.showSaveDialog(browserWindow, {
        title: 'Save Screenshot',
        defaultPath: defaultFilename,
        filters: [
          { name: 'PNG Image', extensions: ['png'] },
          { name: 'JPEG Image', extensions: ['jpg', 'jpeg'] }
        ]
      });

      if (canceled || !filePath) return false;

      const buffer = filePath.endsWith('.jpg') || filePath.endsWith('.jpeg')
        ? image.toJPEG(90)
        : image.toPNG();

      fs.writeFileSync(filePath, buffer);
      return true;
    } catch (e) {
      return false;
    }
  }
}

module.exports = new CaptureController();

