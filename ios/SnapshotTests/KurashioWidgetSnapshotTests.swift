import SwiftUI
import WidgetKit
import XCTest

/// kurashioのホーム画面・ロック画面ウィジェット（`ios/KurashioWidget`）を見本データで画像へ書き出す（#898）。
/// 対応サイズは各`Widget`の`.supportedFamilies`と揃える。値はすべて見本で、実際のデータは使わない
final class KurashioWidgetSnapshotTests: XCTestCase {
    private static let directory = "ios/KurashioWidget/"

    private static let sensors: [SharedWidgetSnapshot.Sensor] = [
        .init(id: 1, name: "リビング", temperature: 24.6, humidity: 58, co2: 720, co2Level: "good", stale: false, measuredAt: measuredAt),
        .init(id: 2, name: "寝室", temperature: 22.9, humidity: 52, co2: 980, co2Level: "elevated", stale: false, measuredAt: measuredAt),
        .init(id: 3, name: "書斎", temperature: 25.3, humidity: 49, co2: nil, co2Level: nil, stale: false, measuredAt: measuredAt),
        .init(id: 4, name: "玄関", temperature: 21.4, humidity: 61, co2: nil, co2Level: nil, stale: false, measuredAt: measuredAt),
    ]

    /// 値を測った時刻（JSTの文字列）。「今日の○時 取得」と出るよう、現在時刻から作る
    private static var measuredAt: String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "Asia/Tokyo")
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
        return formatter.string(from: Date())
    }

    private static func garbageDays(now: Date) -> [SharedWidgetSnapshot.GarbageDay] {
        let calendar = GarbageCalendar.calendar
        let formatter = DateFormatter()
        formatter.calendar = calendar
        formatter.timeZone = GarbageCalendar.timeZone
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        let weekdays = ["日", "月", "火", "水", "木", "金", "土"]
        let sample: [(Int, [(String, String)])] = [
            (1, [("燃えるごみ", "#e67e22")]),
            (3, [("不燃ごみ", "#7f8c8d")]),
            (5, [("燃えるごみ", "#e67e22")]),
            (7, [("資源", "#1abc9c")]),
        ]
        return sample.compactMap { offset, categories in
            guard let date = calendar.date(byAdding: .day, value: offset, to: calendar.startOfDay(for: now)) else { return nil }
            return .init(
                date: formatter.string(from: date),
                weekday: weekdays[calendar.component(.weekday, from: date) - 1],
                categories: categories.map { .init(name: $0.0, color: $0.1) }
            )
        }
    }

    private static func snapshot(now: Date) -> SharedWidgetSnapshot.Snapshot {
        SharedWidgetSnapshot.Snapshot(
            roomTemperature: 24.6,
            roomHumidity: 58,
            defaultSensorId: 1,
            sensors: sensors,
            garbageLabel: "燃えるごみ",
            garbageDaysUntil: 1,
            garbageUpcoming: garbageDays(now: now),
            garbageCollectionTime: "08:30",
            todayKwh: 9.4,
            todayCostYen: 312,
            yesterdayKwh: 8.6,
            monthKwh: 142,
            energyDate: EnergyDay.string(for: now),
            remoteButtons: [
                .init(id: "a", label: "照明オン", groupName: "リビング"),
                .init(id: "b", label: "照明オフ", groupName: "リビング"),
                .init(id: "c", label: "照明オン", groupName: "寝室"),
                .init(id: "d", label: "照明オフ", groupName: "寝室"),
                .init(id: "e", label: "テレビ", groupName: "リビング"),
                .init(id: "f", label: "扇風機", groupName: "寝室"),
            ],
            aircons: [
                .init(id: 1, name: "リビング", power: "ON", mode: "COOLING", roomTemperature: 27.8, targetTemperature: 26.0),
            ]
        )
    }

    @MainActor
    func testWriteWidgetSnapshots() throws {
        guard var writer = try WidgetSnapshotWriter.fromEnvironment() else {
            throw XCTSkip("SNAPSHOT_OUT が無いため書き出しません")
        }
        let now = Date()
        let snapshot = Self.snapshot(now: now)

        // センサー（KurashioWidget）: 2段・4か所を並べる設定で、サイズごとの見え方が分かるようにする
        let sensorEntry = KurashioEntry(
            date: now, snapshot: snapshot, sensorId: 1, secondSensorId: 2, thirdSensorId: 3, fourthSensorId: 4,
            pressResult: nil, refreshState: .active(lastFetched: now)
        )
        let sensorFamilies: [(WidgetFamily, WidgetSnapshotSurface)] = [
            (.systemSmall, .systemSmall),
            (.systemMedium, .systemMedium),
            (.systemLarge, .systemLarge),
            (.accessoryCircular, .accessoryCircular),
            (.accessoryRectangular, .accessoryRectangular),
            (.accessoryInline, .accessoryInline),
        ]
        for (family, surface) in sensorFamilies {
            try writer.write(path: Self.directory + "KurashioWidget.swift", widget: "KurashioWidget", surface: surface) {
                KurashioWidgetView(entry: sensorEntry, family: family)
            }
        }

        // ごみの日（GarbageWidget）
        let garbageEntry = GarbageEntry(
            date: now,
            upcoming: GarbageCalendar.upcoming(from: Self.garbageDays(now: now), collectionTime: "08:30", at: now)
        )
        for (family, surface) in [(WidgetFamily.systemSmall, WidgetSnapshotSurface.systemSmall), (.systemMedium, .systemMedium)] {
            try writer.write(path: Self.directory + "GarbageWidget.swift", widget: "GarbageWidget", surface: surface) {
                GarbageWidgetView(entry: garbageEntry, family: family)
            }
        }

        // 電気の操作（KurashioRemoteWidget）・エアコンの操作（KurashioAirconWidget）
        let controlEntry = ControlEntry(date: now, snapshot: snapshot, pressResult: nil)
        for (family, surface) in [(WidgetFamily.systemSmall, WidgetSnapshotSurface.systemSmall), (.systemMedium, .systemMedium)] {
            try writer.write(path: Self.directory + "RemoteWidget.swift", widget: "KurashioRemoteWidget", surface: surface) {
                RemoteWidgetView(entry: controlEntry, family: family)
            }
            try writer.write(path: Self.directory + "AirconWidget.swift", widget: "KurashioAirconWidget", surface: surface) {
                AirconWidgetView(entry: controlEntry, family: family)
            }
        }

        // 今日の電気（KurashioEnergyWidget。Smallのみ）
        let energyEntry = EnergyEntry(date: now, snapshot: snapshot)
        try writer.write(path: Self.directory + "EnergyWidget.swift", widget: "KurashioEnergyWidget", surface: .systemSmall) {
            EnergyWidgetView(entry: energyEntry)
        }

        try writer.finish()
    }
}
