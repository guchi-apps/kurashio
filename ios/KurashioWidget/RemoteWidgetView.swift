import AppIntents
import SwiftUI
import WidgetKit

struct RemoteWidgetView: View {
    let entry: ControlEntry
    /// 置き場所（サイズ）。書き出し（`ios/SnapshotTests`）が環境値を差し替えられないため引数で受ける（#898）
    let family: WidgetFamily

    var body: some View {
        let buttons = entry.snapshot?.remoteButtons ?? []
        Group {
            if entry.snapshot == nil {
                Text("アプリでダッシュボードを開いてください")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if buttons.isEmpty {
                Text("表示する電気のボタンがありません")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                content(buttons: buttons)
            }
        }
        .containerBackground(.fill.tertiary, for: .widget)
    }

    @ViewBuilder
    private func content(buttons: [SharedWidgetSnapshot.RemoteButton]) -> some View {
        let isSmall = family == .systemSmall
        let shown = Array(buttons.prefix(isSmall ? 2 : 6))
        VStack(alignment: .leading, spacing: 6) {
            Text("電気の操作")
                .font(.caption2)
                .foregroundStyle(.secondary)
            LazyVGrid(
                columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: isSmall ? 1 : 3),
                spacing: 6
            ) {
                ForEach(shown, id: \.id) { button in
                    Button(intent: PressRemoteButtonIntent(buttonId: button.id)) {
                        VStack(alignment: .leading, spacing: 1) {
                            if !button.groupName.isEmpty {
                                Text(button.groupName)
                                    .font(.system(size: 10))
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }
                            HStack(spacing: 4) {
                                Text(button.label)
                                    .font(.caption.bold())
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.7)
                                if let mark = ControlResultMark.mark(for: button.id, in: entry.pressResult) {
                                    Text(mark.text)
                                        .font(.system(size: 10, weight: .bold))
                                        .foregroundStyle(mark.isFailure ? .red : (mark.isUnknown ? .orange : .green))
                                }
                            }
                        }
                        .padding(.horizontal, 8)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                        .background(Color.accentColor.opacity(0.15))
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)
                }
            }
            .frame(maxHeight: .infinity)
        }
    }
}
