import SwiftUI
import WidgetKit

/// 今日の消費電力だけを出すSmallウィジェット（#648）。室温の「KurashioWidget」とは別のkindで、
/// 設定は持たない。値はダッシュボードが書き写したスナップショットを読むだけで、通信はしない。
/// kind は `WebViewModel.reloadWidgetTimelines()` の `reloadAllTimelines()` で再評価される。
struct KurashioEnergyWidget: Widget {
    let kind: String = "KurashioEnergyWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: EnergyTimelineProvider()) { entry in
            EnergyWidgetView(entry: entry)
        }
        .configurationDisplayName("今日の電気")
        .description("今日の消費電力と電気代、昨日との比較、今月の累計を表示します。")
        .supportedFamilies([.systemSmall])
    }
}

struct EnergyEntry: TimelineEntry {
    let date: Date
    let snapshot: SharedWidgetSnapshot.Snapshot?
}

struct EnergyTimelineProvider: TimelineProvider {
    func placeholder(in context: Context) -> EnergyEntry {
        EnergyEntry(date: Date(), snapshot: preview)
    }

    func getSnapshot(in context: Context, completion: @escaping (EnergyEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : EnergyEntry(date: Date(), snapshot: SharedWidgetSnapshot.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<EnergyEntry>) -> Void) {
        // 更新はアプリ側の `reloadAllTimelines()` で届く。0時を過ぎても前日の値を「今日」と
        // 出し続けないよう、翌日0時（JST）のエントリを積んでおく（表示側が日付の食い違いを見て切り替える）
        let now = Date()
        let snapshot = SharedWidgetSnapshot.load()
        var entries = [EnergyEntry(date: now, snapshot: snapshot)]
        if let midnight = EnergyDay.nextMidnight(after: now) {
            entries.append(EnergyEntry(date: midnight, snapshot: snapshot))
        }
        completion(Timeline(entries: entries, policy: .never))
    }

    private var preview: SharedWidgetSnapshot.Snapshot {
        SharedWidgetSnapshot.Snapshot(
            roomTemperature: nil, roomHumidity: nil, defaultSensorId: nil, sensors: nil,
            garbageLabel: nil, garbageDaysUntil: nil,
            todayKwh: 9.4, todayCostYen: 312, yesterdayKwh: 8.6, monthKwh: 142, energyDate: nil,
            remoteButtons: nil
        )
    }
}

/// 日付は端末のタイムゾーンではなくJSTで数える（Web側の `breakdown.today.date` がJSTのため）
enum EnergyDay {
    private static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Tokyo") ?? .current
        return calendar
    }

    static func string(for date: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    static func nextMidnight(after date: Date) -> Date? {
        calendar.nextDate(after: date, matching: DateComponents(hour: 0, minute: 0, second: 0), matchingPolicy: .nextTime)
    }
}
