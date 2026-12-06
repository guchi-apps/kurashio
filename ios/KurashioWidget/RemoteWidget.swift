import AppIntents
import SwiftUI
import WidgetKit

/// 電気の操作ウィジェット（Small・Medium。#649）。ダッシュボードで表示中のボタンを並べる。
/// 押すとアプリが前面に出て、ログイン済みのWebセッションが送る（#546と同じ）
struct KurashioRemoteWidget: Widget {
    let kind: String = "KurashioRemoteWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: ControlTimelineProvider()) { entry in
            RemoteWidgetRoot(entry: entry)
        }
        .configurationDisplayName("電気の操作")
        .description("登録した電気のボタンを押せます。押すとアプリが開いて送信します。")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

/// 環境値のサイズを読んで表示のビューへ渡す（表示のビューは引数で受ける。#898）
private struct RemoteWidgetRoot: View {
    let entry: ControlEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        RemoteWidgetView(entry: entry, family: family)
    }
}
