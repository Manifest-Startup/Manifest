import SwiftUI

// The person's workspace beyond ideas: what Manifest remembers, their notes,
// and what Manifest's AI has spent on their key. Same operations as the web's
// Account → Memory, /notes and Account → Billing.

// MARK: Memory

/// Everything Manifest (and every agent the person uses) remembers, grouped by
/// idea. Each fact can be corrected or forgotten.
struct MemoryView: View {
    @State private var memories: [Memory] = []
    @State private var loaded = false
    @State private var error: String?
    @State private var editing: Memory?
    @State private var query = ""

    private var groups: [(title: String, items: [Memory])] {
        let q = query.trimmed
        let shown = q.isEmpty ? memories : memories.filter { $0.text.localizedCaseInsensitiveContains(q) }
        let byIdea = Dictionary(grouping: shown) { $0.ideaTitle?.nilIfEmpty ?? "About you" }
        return byIdea.keys.sorted { a, b in
            a == "About you" ? true : b == "About you" ? false : a.localizedCompare(b) == .orderedAscending
        }.map { ($0, byIdea[$0] ?? []) }
    }

    var body: some View {
        List {
            if let error {
                Section { ErrorBanner(message: error) { Task { await load() } } }
                    .listRowBackground(Color.clear)
            }
            if loaded && memories.isEmpty {
                ContentUnavailableView(
                    "Nothing remembered yet",
                    systemImage: "brain",
                    description: Text("As you work, Manifest and your agents keep short facts here: your goals, decisions and what you've learned about each idea.")
                )
                .listRowBackground(Color.clear)
            }
            ForEach(groups, id: \.title) { group in
                Section(group.title) {
                    ForEach(group.items) { memory in
                        Button { editing = memory } label: { MemoryRow(memory: memory) }
                            .buttonStyle(.plain)
                            .swipeActions {
                                Button("Forget", role: .destructive) { Task { await forget(memory) } }
                            }
                            .contextMenu {
                                Button { editing = memory } label: { Label("Edit", systemImage: "pencil") }
                                Button(role: .destructive) { Task { await forget(memory) } } label: {
                                    Label("Forget", systemImage: "trash")
                                }
                            }
                    }
                }
            }
        }
        .overlay { if !loaded && error == nil { ProgressView() } }
        .searchable(text: $query, prompt: "Search what's remembered")
        .navigationTitle("Memory")
        .refreshable { await load() }
        .task { await load() }
        .sheet(item: $editing) { memory in
            MemoryEditor(memory: memory) { updated in
                if let index = memories.firstIndex(where: { $0.id == updated.id }) { memories[index] = updated }
            }
        }
    }

    private func load() async {
        do {
            memories = try await API.memories()
            error = nil
        } catch APIError.cancelled {
        } catch {
            self.error = error.localizedDescription
        }
        loaded = true
    }

    private func forget(_ memory: Memory) async {
        let before = memories
        withAnimation(Theme.snappy) { memories.removeAll { $0.id == memory.id } }
        do {
            try await API.forgetMemory(id: memory.id)
        } catch {
            memories = before
            self.error = error.localizedDescription
        }
    }
}

private struct MemoryRow: View {
    let memory: Memory

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(memory.text)
                .font(.body)
                .foregroundStyle(Theme.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 6) {
                Text(memory.kindTitle)
                if let source = memory.source?.nilIfEmpty { Text("·"); Text(source) }
                if let date = memory.updatedAt ?? memory.createdAt { Text("·"); Text(Format.relative(date)) }
            }
            .font(.caption)
            .foregroundStyle(Theme.secondaryText)
        }
        .padding(.vertical, 2)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Edit or forget")
    }
}

private struct MemoryEditor: View {
    let memory: Memory
    let onSave: (Memory) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var text: String
    @State private var saving = false
    @State private var error: String?

    /// The server keeps each memory to one short sentence (500 characters).
    private let limit = 500

    init(memory: Memory, onSave: @escaping (Memory) -> Void) {
        self.memory = memory
        self.onSave = onSave
        _text = State(initialValue: memory.text)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Memory", text: $text, axis: .vertical).lineLimit(3...)
                } footer: {
                    Text("\(text.count)/\(limit) · Every agent you use with Manifest reads this.")
                        .monospacedDigit()
                        .foregroundStyle(text.count > limit ? Theme.danger : Theme.secondaryText)
                }
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
            }
            .navigationTitle(memory.kindTitle)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .fontWeight(.semibold)
                        .disabled(saving || text.trimmed.isEmpty || text.count > limit || text.trimmed == memory.text)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func save() {
        saving = true
        Task {
            do {
                onSave(try await API.updateMemory(id: memory.id, text: text.trimmed))
                dismiss()
            } catch {
                self.error = error.localizedDescription
                saving = false
            }
        }
    }
}

// MARK: Notes

/// The person's Markdown notes (the vault the web shows at /notes and the
/// desktop vault sync keeps on disk). Read here; edited where they live.
struct NotesView: View {
    @State private var notes: [VaultNote] = []
    @State private var loaded = false
    @State private var error: String?
    @State private var query = ""

    private var groups: [(folder: String, notes: [VaultNote])] {
        let q = query.trimmed
        let shown = q.isEmpty ? notes : notes.filter {
            $0.path.localizedCaseInsensitiveContains(q) || ($0.content ?? "").localizedCaseInsensitiveContains(q)
        }
        let byFolder = Dictionary(grouping: shown, by: \.folder)
        return byFolder.keys.sorted().map { folder in
            (folder, (byFolder[folder] ?? []).sorted { ($0.updatedAt ?? .distantPast) > ($1.updatedAt ?? .distantPast) })
        }
    }

    var body: some View {
        List {
            if let error {
                Section { ErrorBanner(message: error) { Task { await load() } } }
                    .listRowBackground(Color.clear)
            }
            if loaded && notes.isEmpty {
                ContentUnavailableView(
                    "No notes yet",
                    systemImage: "note.text",
                    description: Text("Notes you or your agents save to Manifest appear here, alongside each idea's conversations and memory.")
                )
                .listRowBackground(Color.clear)
            }
            ForEach(groups, id: \.folder) { group in
                Section(group.folder) {
                    ForEach(group.notes) { note in
                        NavigationLink { NoteReader(note: note) } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(note.title).font(.body.weight(.medium)).lineLimit(1)
                                if let preview = note.content?.markdownPreview.nilIfEmpty {
                                    Text(preview).font(.caption).foregroundStyle(Theme.secondaryText).lineLimit(2)
                                }
                            }
                            .padding(.vertical, 2)
                        }
                    }
                }
            }
        }
        .overlay { if !loaded && error == nil { ProgressView() } }
        .searchable(text: $query, prompt: "Search notes")
        .navigationTitle("Notes")
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        do {
            notes = try await API.notes()
            error = nil
        } catch APIError.cancelled {
        } catch {
            self.error = error.localizedDescription
        }
        loaded = true
    }
}

private struct NoteReader: View {
    let note: VaultNote

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let date = note.updatedAt {
                    Text("Updated \(Format.relative(date))").font(.caption).foregroundStyle(Theme.tertiaryText)
                }
                MarkdownView(markdown: note.content ?? "")
            }
            .padding(Theme.gutter)
            .frame(maxWidth: 720, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .screenBackground()
        .navigationTitle(note.title)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                ShareLink(item: note.content ?? "", subject: Text(note.title)) {
                    Label("Share", systemImage: "square.and.arrow.up")
                }
            }
        }
    }
}

private extension String {
    /// The first lines of a note without front matter or Markdown symbols.
    var markdownPreview: String {
        var body = self
        if body.hasPrefix("---"), let end = body.range(of: "\n---", range: body.index(body.startIndex, offsetBy: 3)..<body.endIndex) {
            body = String(body[end.upperBound...])
        }
        return body
            .split(separator: "\n")
            .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: "#>*-_` ").union(.whitespaces)) }
            .filter { !$0.isEmpty }
            .prefix(3)
            .joined(separator: " ")
    }
}

// MARK: Spend

/// What Manifest's AI has cost this month on the person's own key, and the
/// monthly cap that stops it. Same numbers as the web's Account → Billing.
struct SpendView: View {
    @State private var dashboard: CostDashboard?
    @State private var cap: Double = 20
    @State private var error: String?
    @State private var saving = false
    @State private var toast: Toast?

    private static let capChoices: [Double] = [5, 10, 20, 50, 100, 250]

    var body: some View {
        Form {
            if let error {
                Section { Text(error).foregroundStyle(Theme.danger) }
            }
            if let dashboard {
                Section {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(alignment: .firstTextBaseline) {
                            Text(Format.currency(dashboard.spend.totalBillableUsd))
                                .font(.metric)
                                .contentTransition(.numericText())
                            Text("of \(Format.currency(dashboard.limits.monthlyVariableCapUsd))")
                                .foregroundStyle(Theme.secondaryText)
                        }
                        Gauge(value: min(dashboard.pctOfCap, 100), in: 0...100) { EmptyView() }
                            .gaugeStyle(.linearCapacity)
                            .tint(tint(dashboard.warnLevel))
                        Text("\(Format.currency(dashboard.remainingUsd)) left this month · \(dashboard.spend.eventCount) AI calls")
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                    }
                    .padding(.vertical, 4)
                    .accessibilityElement(children: .combine)
                } header: {
                    Text("This month")
                } footer: {
                    Text("Manifest's AI runs on your own OpenAI key. These are estimates of what OpenAI will bill you; agents you use with Manifest don't add to it.")
                }

                if !dashboard.spend.byAgentKind.isEmpty {
                    Section("By feature") {
                        ForEach(dashboard.spend.byAgentKind.sorted { $0.billableUsd > $1.billableUsd }, id: \.label) { row in
                            LabeledContent(row.label.featureTitle, value: Format.currency(row.billableUsd))
                                .monospacedDigit()
                        }
                    }
                }

                Section {
                    Picker("Monthly cap", selection: $cap) {
                        ForEach(Self.capChoices + (Self.capChoices.contains(cap) ? [] : [cap]), id: \.self) {
                            Text(Format.currency($0)).tag($0)
                        }
                    }
                    .onChange(of: cap) { old, new in
                        guard old != new, new != dashboard.limits.monthlyVariableCapUsd else { return }
                        Task { await update(cap: new) }
                    }
                    Toggle("Pause Manifest's AI", isOn: Binding(
                        get: { dashboard.limits.paused },
                        set: { paused in Task { await update(paused: paused) } }
                    ))
                } header: {
                    Text("Limits")
                } footer: {
                    Text("When the cap is reached or AI is paused, Manifest stops generating until next month or until you raise it.")
                }
                .disabled(saving)
            } else if error == nil {
                Section { ProgressView().frame(maxWidth: .infinity) }
            }
        }
        .navigationTitle("Spend")
        .toast($toast)
        .refreshable { await load() }
        .task { await load() }
    }

    private func tint(_ level: String) -> Color {
        switch level {
        case "over", "critical": Theme.danger
        case "elevated": Theme.warning
        default: Theme.accent
        }
    }

    private func load() async {
        do {
            let loaded = try await API.costDashboard()
            dashboard = loaded
            cap = loaded.limits.monthlyVariableCapUsd
            error = nil
        } catch APIError.cancelled {
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func update(cap: Double? = nil, paused: Bool? = nil) async {
        saving = true
        defer { saving = false }
        do {
            try await API.setCostCap(monthlyUsd: cap, paused: paused)
            await load()
            toast = Toast(message: "Saved")
        } catch {
            self.error = error.localizedDescription
            await load()
        }
    }
}

private extension String {
    /// "idea_qualification" → "Idea qualification".
    var featureTitle: String {
        let words = replacingOccurrences(of: "_", with: " ")
        return words.prefix(1).uppercased() + words.dropFirst()
    }
}
