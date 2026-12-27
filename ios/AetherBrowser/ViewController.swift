import UIKit
import WebKit

class ViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, UITextFieldDelegate {

    private var webView: WKWebView!
    private let topBar = UIView()
    private let searchField = UITextField()
    private let shieldsButton = UIButton(type: .system)
    private let progressBar = UIProgressView(progressViewStyle: .bar)

    // Sleek iOS Bottom Navigation Bar
    private let bottomBar = UIView()
    private let backButton = UIButton(type: .system)
    private let forwardButton = UIButton(type: .system)
    private let shareButton = UIButton(type: .system)
    private let homeButton = UIButton(type: .system)
    private let reloadButton = UIButton(type: .system)
    private let refreshControl = UIRefreshControl()

    private static let homeURL = URL(string: "https://duckduckgo.com")!
    private static let shieldsKey = "shieldsEnabled"
    private var observations: [NSKeyValueObservation] = []
    private var blockList: WKContentRuleList?
    private var hideAdsScript: WKUserScript!
    private var shieldsEnabled = UserDefaults.standard.object(forKey: ViewController.shieldsKey) as? Bool ?? true

    /// Ad and tracker companies. Requests to them from other sites are stopped by WebKit itself.
    private static let blockedDomains = [
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com",
        "amazon-adsystem.com", "adnxs.com", "criteo.com", "criteo.net", "scorecardresearch.com",
        "outbrain.com", "taboola.com", "rubiconproject.com", "pubmatic.com", "openx.net", "moatads.com",
        "quantserve.com", "casalemedia.com", "bidswitch.net", "advertising.com", "adcolony.com",
        "applovin.com", "chartbeat.com", "hotjar.com", "segment.io", "omtrdc.net", "demdex.net",
        "smartadserver.com", "yieldmo.com", "admob.com", "trafficstars.com", "popads.net",
        "propellerads.com", "zergnet.com", "exoclick.com", "infolinks.com"
    ]

    override func viewDidLoad() {
        super.viewDidLoad()
        setupUI()
        setupWebView()
        loadBlockList { [weak self] in self?.loadHome() }
    }

    private func setupUI() {
        view.backgroundColor = UIColor(red: 11/255, green: 15/255, blue: 20/255, alpha: 1.0) // Obsidian Black

        // Top Navigation Bar
        topBar.translatesAutoresizingMaskIntoConstraints = false
        topBar.backgroundColor = UIColor(red: 18/255, green: 27/255, blue: 43/255, alpha: 1.0) // Midnight Navy
        view.addSubview(topBar)

        // Search Field
        searchField.translatesAutoresizingMaskIntoConstraints = false
        searchField.backgroundColor = UIColor(red: 25/255, green: 35/255, blue: 50/255, alpha: 1.0)
        searchField.textColor = .white
        searchField.font = UIFont.systemFont(ofSize: 14, weight: .medium)
        searchField.attributedPlaceholder = NSAttributedString(
            string: "Search or enter address",
            attributes: [.foregroundColor: UIColor(white: 1, alpha: 0.6)])
        searchField.clearButtonMode = .whileEditing
        searchField.accessibilityLabel = "Address"
        searchField.layer.cornerRadius = 18
        searchField.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 14, height: 36))
        searchField.leftViewMode = .always
        searchField.autocorrectionType = .no
        searchField.autocapitalizationType = .none
        searchField.keyboardType = .webSearch
        searchField.returnKeyType = .go
        searchField.delegate = self
        topBar.addSubview(searchField)

        // Shields Button
        shieldsButton.translatesAutoresizingMaskIntoConstraints = false
        shieldsButton.addTarget(self, action: #selector(toggleShields), for: .touchUpInside)
        topBar.addSubview(shieldsButton)

        // Progress Bar
        progressBar.translatesAutoresizingMaskIntoConstraints = false
        progressBar.progressTintColor = UIColor(red: 53/255, green: 216/255, blue: 242/255, alpha: 1.0) // Electric Cyan
        progressBar.trackTintColor = .clear
        view.addSubview(progressBar)

        // Bottom Navigation Bar
        bottomBar.translatesAutoresizingMaskIntoConstraints = false
        bottomBar.backgroundColor = UIColor(red: 18/255, green: 27/255, blue: 43/255, alpha: 1.0) // Midnight Navy
        view.addSubview(bottomBar)

        let stackView = UIStackView()
        stackView.translatesAutoresizingMaskIntoConstraints = false
        stackView.axis = .horizontal
        stackView.distribution = .equalSpacing
        stackView.alignment = .center
        bottomBar.addSubview(stackView)

        configureNavButton(backButton, symbol: "chevron.left", label: "Back", action: #selector(handleBack))
        configureNavButton(forwardButton, symbol: "chevron.right", label: "Forward", action: #selector(handleForward))
        configureNavButton(shareButton, symbol: "square.and.arrow.up", label: "Share", action: #selector(handleShare))
        configureNavButton(homeButton, symbol: "house", label: "Home", action: #selector(handleHome))
        configureNavButton(reloadButton, symbol: "arrow.clockwise", label: "Reload", action: #selector(handleReload))

        stackView.addArrangedSubview(backButton)
        stackView.addArrangedSubview(forwardButton)
        stackView.addArrangedSubview(shareButton)
        stackView.addArrangedSubview(homeButton)
        stackView.addArrangedSubview(reloadButton)

        NSLayoutConstraint.activate([
            topBar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            topBar.heightAnchor.constraint(equalToConstant: 54),

            shieldsButton.leadingAnchor.constraint(equalTo: topBar.leadingAnchor, constant: 12),
            shieldsButton.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),
            shieldsButton.widthAnchor.constraint(equalToConstant: 32),

            searchField.leadingAnchor.constraint(equalTo: shieldsButton.trailingAnchor, constant: 8),
            searchField.trailingAnchor.constraint(equalTo: topBar.trailingAnchor, constant: -12),
            searchField.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),
            searchField.heightAnchor.constraint(equalToConstant: 36),

            progressBar.topAnchor.constraint(equalTo: topBar.bottomAnchor),
            progressBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            progressBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            progressBar.heightAnchor.constraint(equalToConstant: 2),

            bottomBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bottomBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottomBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            bottomBar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -50),

            stackView.leadingAnchor.constraint(equalTo: bottomBar.leadingAnchor, constant: 24),
            stackView.trailingAnchor.constraint(equalTo: bottomBar.trailingAnchor, constant: -24),
            stackView.topAnchor.constraint(equalTo: bottomBar.topAnchor, constant: 6),
            stackView.heightAnchor.constraint(equalToConstant: 40)
        ])
    }

    private func configureNavButton(_ button: UIButton, symbol: String, label: String, action: Selector) {
        button.setImage(UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .medium)), for: .normal)
        button.accessibilityLabel = label
        button.tintColor = UIColor(red: 226/255, green: 232/255, blue: 240/255, alpha: 1.0)
        button.addTarget(self, action: action, for: .touchUpInside)
        button.widthAnchor.constraint(equalToConstant: 44).isActive = true
        button.heightAnchor.constraint(equalToConstant: 40).isActive = true
    }

    private func setupWebView() {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true

        // Hides ad boxes and skips YouTube ads
        let blockScript = """
        (function() {
          var css = '.ad-container, .ad-banner, .advertisement, [id^="google_ads"], ' +
                    'iframe[src*="doubleclick"], .ytp-ad-module, .video-ads, ' +
                    'ytd-promoted-video-renderer, ytd-display-ad-renderer ' +
                    '{ display: none !important; }';
          var style = document.createElement('style');
          style.textContent = css;
          if (document.head) document.head.appendChild(style);
          if (location.hostname.includes('youtube.com')) {
            setInterval(function() {
              var skipBtn = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button');
              if (skipBtn) skipBtn.click();
              var vid = document.querySelector('video');
              var ad = document.querySelector('.ad-showing, .video-ads');
              if (vid && ad && isFinite(vid.duration)) { vid.currentTime = vid.duration; }
            }, 500);
          }
        })();
        """
        hideAdsScript = WKUserScript(source: blockScript, injectionTime: .atDocumentEnd, forMainFrameOnly: false)
        webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true // Native Safari/Brave swipe gestures
        webView.backgroundColor = UIColor(red: 11/255, green: 15/255, blue: 20/255, alpha: 1.0)
        webView.isOpaque = false

        // Pull to refresh
        refreshControl.addTarget(self, action: #selector(handlePullToRefresh), for: .valueChanged)
        webView.scrollView.refreshControl = refreshControl

        view.addSubview(webView)

        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: progressBar.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: bottomBar.topAnchor)
        ])

        observations = [
            webView.observe(\.estimatedProgress) { [weak self] view, _ in
                self?.progressBar.progress = Float(view.estimatedProgress)
                self?.progressBar.isHidden = view.estimatedProgress >= 1
            },
            webView.observe(\.url) { [weak self] view, _ in
                // Also fires on sites that change page without loading a new one
                guard let self = self, !self.searchField.isEditing else { return }
                self.searchField.text = view.url?.absoluteString
            },
            webView.observe(\.canGoBack) { [weak self] _, _ in self?.updateNavControls() },
            webView.observe(\.canGoForward) { [weak self] _, _ in self?.updateNavControls() }
        ]
        updateNavControls()
        applyShields()
    }

    // MARK: Shields

    private func loadBlockList(done: @escaping () -> Void) {
        let rules = Self.blockedDomains.map { domain -> [String: Any] in
            let pattern = "^https?://([^/]+\\.)?" + domain.replacingOccurrences(of: ".", with: "\\.") + "[:/]"
            return ["trigger": ["url-filter": pattern, "load-type": ["third-party"]], "action": ["type": "block"]]
        }
        guard let data = try? JSONSerialization.data(withJSONObject: rules),
              let json = String(data: data, encoding: .utf8) else { return done() }
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "aether-shields", encodedContentRuleList: json) { [weak self] list, error in
            DispatchQueue.main.async {
                if let error = error { NSLog("Shields list failed: %@", error.localizedDescription) }
                self?.blockList = list
                self?.applyShields()
                done()
            }
        }
    }

    private func applyShields() {
        let controller = webView.configuration.userContentController
        controller.removeAllUserScripts()
        controller.removeAllContentRuleLists()
        if shieldsEnabled {
            controller.addUserScript(hideAdsScript)
            if let list = blockList { controller.add(list) }
        }
        shieldsButton.setImage(UIImage(systemName: shieldsEnabled ? "shield.fill" : "shield.slash"), for: .normal)
        shieldsButton.tintColor = shieldsEnabled ? UIColor(red: 53/255, green: 216/255, blue: 242/255, alpha: 1) : .lightGray
        shieldsButton.accessibilityLabel = shieldsEnabled ? "Shields on" : "Shields off"
    }

    // MARK: Pages

    func loadHome() {
        webView.load(URLRequest(url: Self.homeURL))
    }

    /// Turns what was typed into an address, or a search when it is not one
    static func address(for text: String) -> URL {
        let lower = text.lowercased()
        if lower.hasPrefix("http://") || lower.hasPrefix("https://"), let url = URL(string: text) { return url }
        if text.contains("."), !text.contains(" "), !text.contains("://"), !text.hasSuffix("."),
           let url = URL(string: "https://" + text), url.host != nil { return url }
        var search = URLComponents(string: "https://duckduckgo.com/")!
        search.queryItems = [URLQueryItem(name: "q", value: text)]
        // URLComponents leaves "+" as it is, which a search engine reads as a space
        search.percentEncodedQuery = search.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        return search.url ?? homeURL
    }

    func textFieldDidBeginEditing(_ textField: UITextField) {
        DispatchQueue.main.async { textField.selectAll(nil) }
    }

    func textFieldDidEndEditing(_ textField: UITextField) {
        if textField.text?.isEmpty ?? true { textField.text = webView.url?.absoluteString }
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        textField.resignFirstResponder()
        guard let text = textField.text?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return true }

        webView.load(URLRequest(url: Self.address(for: text)))
        return true
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        refreshControl.endRefreshing()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        refreshControl.endRefreshing()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        refreshControl.endRefreshing()
        let failure = error as NSError
        // Stopped by the user, or turned into something other than a page: nothing went wrong
        if failure.code == NSURLErrorCancelled || failure.domain == "WebKitErrorDomain" { return }
        let alert = UIAlertController(title: "This page did not open", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .cancel))
        if let url = failure.userInfo[NSURLErrorFailingURLErrorKey] as? URL {
            alert.addAction(UIAlertAction(title: "Try again", style: .default) { [weak self] _ in
                self?.webView.load(URLRequest(url: url))
            })
        }
        present(alert, animated: true)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload() // iOS stopped the page to free memory
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else { return decisionHandler(.cancel) }
        if ["tel", "mailto", "sms", "facetime"].contains(scheme) {
            if action.navigationType == .linkActivated { UIApplication.shared.open(url) }
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    /// Links that ask for a new window open here, as there is only one tab
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.navigationType == .linkActivated { webView.load(action.request) }
        return nil
    }

    // Boxes a page shows with alert() and confirm()
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        show(alert, otherwise: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        show(alert) { completionHandler(false) }
    }

    /// WebKit stops the app if a page's question is never answered, so answer it when it cannot be shown
    private func show(_ alert: UIAlertController, otherwise: () -> Void) {
        if presentedViewController == nil { present(alert, animated: true) } else { otherwise() }
    }

    private func updateNavControls() {
        backButton.isEnabled = webView.canGoBack
        backButton.alpha = webView.canGoBack ? 1.0 : 0.35

        forwardButton.isEnabled = webView.canGoForward
        forwardButton.alpha = webView.canGoForward ? 1.0 : 0.35
    }

    @objc private func handleBack() {
        if webView.canGoBack {
            webView.goBack()
        }
    }

    @objc private func handleForward() {
        if webView.canGoForward {
            webView.goForward()
        }
    }

    @objc private func handleHome() {
        loadHome()
    }

    @objc private func handleReload() {
        webView.reload()
    }

    @objc private func handlePullToRefresh() {
        if webView.url == nil { refreshControl.endRefreshing() } else { webView.reload() }
    }

    @objc private func handleShare() {
        guard let url = webView.url else { return }
        let activityVC = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let popover = activityVC.popoverPresentationController {
            popover.sourceView = shareButton
            popover.sourceRect = shareButton.bounds
        }
        present(activityVC, animated: true)
    }

    @objc private func toggleShields() {
        let alert = UIAlertController(
            title: "AETHER Shields",
            message: shieldsEnabled
                ? "On. Blocks \(Self.blockedDomains.count) known ad and tracker companies and hides ad boxes."
                : "Off. Ads and trackers are not blocked.",
            preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: shieldsEnabled ? "Turn off" : "Turn on", style: .default) { [weak self] _ in
            guard let self = self else { return }
            self.shieldsEnabled.toggle()
            UserDefaults.standard.set(self.shieldsEnabled, forKey: Self.shieldsKey)
            self.applyShields()
            self.webView.reload()
        })
        alert.addAction(UIAlertAction(title: "Close", style: .cancel))
        present(alert, animated: true)
    }
}
