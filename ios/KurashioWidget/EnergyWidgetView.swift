import SwiftUI
import WidgetKit

struct EnergyWidgetView: View {
    let entry: EnergyEntry

    var body: some View {
        if let snapshot = entry.snapshot {
            content(snapshot)
        } else {
            message("アプリでダッシュボードを開いてください")
        }
    }

    @ViewBuilder
    private func content(_ snapshot: SharedWidgetSnapshot.Snapshot) -> some View {
        if let kwh = snapshot.todayKwh {
            // `energyDate` が今日と違う＝0時を過ぎて、まだダッシュボードを開いていない。
            // 前日の値を「今日」と出さない（届かない古いWeb版は日付が無いのでそのまま出す）
            if let day = snapshot.energyDate, day != EnergyDay.string(for: entry.date) {
                message("ダッシュボードを開いて更新してください")
            } else {
                EnergyContent(kwh: kwh, snapshot: snapshot)
            }
        } else {
            message("今日の使用量はまだ届いていません")
        }
    }

    private func message(_ text: String) -> some View {
        Text(text)
            .font(.caption)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
            .padding()
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .containerBackground(.fill.tertiary, for: .widget)
    }
}

private struct EnergyContent: View {
    let kwh: Double
    let snapshot: SharedWidgetSnapshot.Snapshot

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 4) {
                Circle().fill(Color.orange).frame(width: 7, height: 7)
                Text("今日の電気")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }

            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(String(format: "%.1f", kwh))
                    .font(.system(size: 34, weight: .bold))
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
                Text("kWh")
                    .font(.caption.bold())
                    .foregroundStyle(.secondary)
            }
            .padding(.top, 4)

            HStack(spacing: 4) {
                if let cost = snapshot.todayCostYen {
                    Text("\(cost)円")
                        .font(.caption.bold())
                }
                Spacer(minLength: 0)
                if let month = snapshot.monthKwh {
                    Text("今月 \(Int(month.rounded())) kWh")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
            }

            Spacer(minLength: 4)

            if let yesterday = snapshot.yesterdayKwh {
                CompareBar(today: kwh, yesterday: yesterday)
                HStack {
                    Text("昨日 \(String(format: "%.1f", yesterday))")
                        .foregroundStyle(.secondary)
                    Spacer(minLength: 0)
                    Text(diffText(kwh - yesterday))
                        .bold()
                        .foregroundStyle(kwh > yesterday ? Color.orange : Color.green)
                }
                .font(.caption2)
                .lineLimit(1)
                .padding(.top, 4)
            } else {
                Text("昨日の記録なし")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .containerBackground(.fill.tertiary, for: .widget)
    }

    private func diffText(_ diff: Double) -> String {
        // 表示の丸め（小数1桁）で0になるものは符号を付けない
        let rounded = (diff * 10).rounded() / 10
        if rounded == 0 { return "±0.0" }
        return String(format: rounded > 0 ? "+%.1f" : "−%.1f", abs(rounded))
    }
}

/// 今日（色つき）と昨日の合計（目盛り）の比較。目盛りを越えたら昨日より多い。
/// 幅は大きい方に少し余白を足した値を100%とする
private struct CompareBar: View {
    let today: Double
    let yesterday: Double

    var body: some View {
        GeometryReader { geo in
            let scale = max(max(today, yesterday) * 1.1, 0.1)
            ZStack(alignment: .leading) {
                Capsule().fill(Color.secondary.opacity(0.25))
                Capsule()
                    .fill(Color.orange)
                    .frame(width: geo.size.width * min(today / scale, 1))
                Rectangle()
                    .fill(Color.primary.opacity(0.55))
                    .frame(width: 2)
                    .offset(x: geo.size.width * min(yesterday / scale, 1) - 1)
            }
        }
        .frame(height: 6)
    }
}
