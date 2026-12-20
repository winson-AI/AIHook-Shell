import Foundation
import Combine

final class Discovery: NSObject, ObservableObject, NetServiceBrowserDelegate, NetServiceDelegate {
    struct Room: Identifiable {
        let id: String
        let endpoint: Endpoint
    }

    @Published private(set) var scanning = false
    @Published private(set) var rooms: [Room] = []
    @Published private(set) var hint = "在电脑上开启附近连接，并加入同一 Wi-Fi。"
    private var browser: NetServiceBrowser?
    private var services: [String: NetService] = [:]
    private var timeout: Timer?

    func search() {
        stop()
        rooms = []
        hint = "正在寻找附近的 AIHook…"
        scanning = true
        let scanner = NetServiceBrowser()
        scanner.delegate = self
        browser = scanner
        scanner.searchForServices(ofType: "_aihook._tcp.", inDomain: "local.")
        timeout = Timer.scheduledTimer(withTimeInterval: 15, repeats: false) { [weak self] _ in
            self?.stop()
        }
    }

    func stop() {
        timeout?.invalidate()
        timeout = nil
        browser?.delegate = nil
        browser?.stop()
        browser = nil
        services.values.forEach { $0.delegate = nil; $0.stop() }
        services = [:]
        if scanning {
            hint = rooms.isEmpty ? "未找到主机。请检查 Wi-Fi 和本地网络权限，或直接扫码加入。" : "选择主机，核对指纹后输入桌面显示的配对码。"
        }
        scanning = false
    }

    func netServiceBrowser(_ browser: NetServiceBrowser, didNotSearch errorDict: [String: NSNumber]) {
        stop()
        hint = "搜索失败。请在「设置 › 隐私与安全性 › 本地网络」中允许 AIHook。"
    }

    func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
        services[service.name] = service
        service.delegate = self
        service.resolve(withTimeout: 5)
    }

    func netServiceBrowser(_ browser: NetServiceBrowser, didRemove service: NetService, moreComing: Bool) {
        services.removeValue(forKey: service.name)?.stop()
        rooms.removeAll { $0.id == service.name }
    }

    func netServiceDidResolveAddress(_ sender: NetService) {
        guard scanning, services[sender.name] === sender, let record = sender.txtRecordData() else { return }
        let txt = NetService.dictionary(fromTXTRecord: record)
        func value(_ key: String) -> String? { txt[key].flatMap { String(data: $0, encoding: .utf8) } }
        guard let host = value("addr"), let fingerprint = value("fp"),
              let endpoint = Endpoint(host: host, port: sender.port, fingerprint: fingerprint) else { return }
        rooms.removeAll { $0.id == sender.name }
        rooms.append(Room(id: sender.name, endpoint: endpoint))
        rooms.sort { $0.id < $1.id }
    }
}
