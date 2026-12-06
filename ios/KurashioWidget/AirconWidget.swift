import AppIntents
import SwiftUI
import WidgetKit

/// エアコンの操作ウィジェット（Small・Medium。ダッシュボードで表示中の1台。#649）。電源のオン・オフと設定温度の±0.5℃。
/// 押すとアプリが前面に出て、ログイン済みのWebセッションが送る。**温度の増減は、押した時点で
/// Web側がエアコンの現在値を読み直して計算する**（ウィジェットの表示値は古いことがある）
struct KurashioAirconWidget: Widget {
    let kind: String = "KurashioAirconWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: ControlTimelineProvider()) { entry in
            AirconWidgetRoot(entry: entry)
        }
        .configurationDisplayName("エアコンの操作")
        .description("エアコンの電源と設定温度を変えられます。押すとアプリが開いて送信します。")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

/// 環境値のサイズを読んで表示のビューへ渡す（表示のビューは引数で受ける。#898）
private struct AirconWidgetRoot: View {
    let entry: ControlEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        AirconWidgetView(entry: entry, family: family)
    }
}
