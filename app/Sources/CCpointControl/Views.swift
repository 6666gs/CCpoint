import ControlCore
import SwiftUI

private extension ScreenSection.Kind {
    var color: Color {
        switch self {
        case .waiting: .red
        case .followUp: .orange
        case .busy: .blue
        case .unknown, .recent: .secondary
        }
    }
}

struct ControlView: View {
    let model: Model

    var body: some View {
        VStack(spacing: 0) {
            Header(model: model)
            Divider()
            ForEach([model.warning, model.message].compactMap { $0 }, id: \.self) { Remark(text: $0) }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if let notice = model.screen.notice {
                        Text(notice).foregroundStyle(.secondary).padding(16)
                    }
                    ForEach(model.screen.sections) { SectionView(section: $0, model: model) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.bottom, 12)
            }
        }
        .font(.system(size: 13))
        .background(Color(nsColor: .windowBackgroundColor))
        .ignoresSafeArea()
    }
}

private struct Header: View {
    let model: Model

    var body: some View {
        HStack(spacing: 8) {
            Text(model.words.title).fontWeight(.semibold)
            Spacer()
            Text(model.screen.updated).font(.system(size: 11)).foregroundStyle(.secondary)
            Button { model.isPinned.toggle() } label: {
                Image(systemName: model.isPinned ? "pin.fill" : "pin")
                    .foregroundStyle(model.isPinned ? Color.accentColor : .secondary)
                    .frame(width: 22, height: 22)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help(model.isPinned ? model.words.unpin : model.words.pin)
            .accessibilityLabel(model.words.alwaysOnTop)
            .accessibilityAddTraits(model.isPinned ? .isSelected : [])
        }
        // The close button sits at the left of this row.
        .padding(.leading, 34)
        .padding(.trailing, 10)
        .frame(height: 32)
    }
}

private struct Remark: View {
    let text: String

    var body: some View {
        Label(text, systemImage: "exclamationmark.triangle")
            .font(.system(size: 12))
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(Color.orange.opacity(0.14))
    }
}

private struct SectionView: View {
    let section: ScreenSection
    let model: Model

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(section.kind.color).frame(width: 7, height: 7).accessibilityHidden(true)
            Text(section.title)
            Spacer()
            Text("\(section.lines.count)").monospacedDigit().foregroundStyle(.secondary)
        }
        .font(.system(size: 11, weight: .semibold))
        .padding(.horizontal, 14)
        .padding(.top, 14)
        .padding(.bottom, 4)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
        ForEach(section.lines) { line in
            LineView(line: line, isQuiet: section.kind == .recent, model: model)
        }
    }
}

private struct LineView: View {
    let line: Line
    let isQuiet: Bool
    let model: Model
    @State private var isHovered = false

    private var isExpanded: Bool { line.canExpand && model.expanded.contains(line.id) }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 6) {
                Button { model.jump(to: line.id) } label: { summary }
                    .buttonStyle(.plain)
                    .help(model.words.openSession)
                    .accessibilityHint(model.words.jumpHint)
                if line.canExpand {
                    expander
                }
            }
            if isExpanded {
                DetailView(line: line, model: model)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 7)
        .background(isHovered ? Color.primary.opacity(0.05) : .clear)
        .onHover { isHovered = $0 }
    }

    private var summary: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(line.row.name).fontWeight(isQuiet ? .regular : .medium).lineLimit(1).truncationMode(.tail)
            Text(line.state).font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1)
            if let step = line.step {
                Text(step).font(.system(size: 12)).lineLimit(2)
                    .foregroundStyle(isQuiet ? AnyShapeStyle(.secondary) : AnyShapeStyle(.primary))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    private var expander: some View {
        Button { model.toggle(line.id) } label: {
            Image(systemName: isExpanded ? "chevron.up" : "chevron.down")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(.secondary)
                .frame(width: 24, height: 24)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(isExpanded ? model.words.hideDetails : model.words.showDetails)
    }
}

private struct DetailView: View {
    let line: Line
    let model: Model

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if line.row.why != "" {
                part(model.words.why) { Text(line.row.why) }
            }
            if line.row.chain != "" {
                part(model.words.steps) { ChainText(chain: line.row.chain) }
            }
            if line.row.answer != "" {
                part(model.words.result) { Text(line.row.answer) }
            }
            HStack(spacing: 8) {
                Button(model.words.openSession) { model.jump(to: line.id) }
                if line.canFollow {
                    Button(model.words.markFollowedUp) { model.follow(line.id) }
                }
            }
            .controlSize(.small)
        }
        .font(.system(size: 12))
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
    }

    private func part(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.system(size: 11)).foregroundStyle(.secondary)
            content()
        }
    }
}

/// The person's own lines, with the step they are on standing out.
private struct ChainText: View {
    let chain: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(Array(chain.split(separator: "\n").enumerated()), id: \.offset) { _, line in
                let isCurrent = line.drop(while: \.isWhitespace).first.map { "▶►".contains($0) } ?? false
                Text(line).fontWeight(isCurrent ? .semibold : .regular)
            }
        }
    }
}
