/** Picture-in-Picture with Chromium's own floating video window. */
class PipController {
  constructor() {
    this.pipWindow = null; // Chromium owns the window
  }

  async togglePip(tabController, tabId) {
    const tab = tabController && tabController.getTab(tabId || tabController.activeTabId);
    if (!tab || !tab.view || tab.isInternal) return { active: false, error: 'Open a page with a video first.' };
    try {
      // The second argument counts as a click, which pages need before opening PiP
      return await tab.view.webContents.mainFrame.executeJavaScript(`(async () => {
        if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return { active: false }; }
        const videos = [...document.querySelectorAll('video')].filter(v => v.readyState > 0 && v.videoWidth);
        const area = v => { const r = v.getBoundingClientRect(); return r.width * r.height; };
        const video = videos.sort((a, b) => (!b.paused - !a.paused) || area(b) - area(a))[0];
        if (!video) return { active: false, error: 'No video found on this page.' };
        video.disablePictureInPicture = false;
        await video.requestPictureInPicture();
        return { active: true };
      })()`, true);
    } catch (e) {
      return { active: false, error: 'This video cannot be shown in Picture-in-Picture.' };
    }
  }

  // Kept for callers of the older API: "close" is the only action the native window needs
  handlePipAction(action, tabController) {
    if (action === 'close' && tabController) this.togglePip(tabController);
  }
}

module.exports = new PipController();
