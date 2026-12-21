import SwiftUI

/// Manifest's idea guide: a conversation, not a questionnaire. It researches the
/// market, looks for where the founder fits, and scores the idea only once
/// there's enough to go on. Opened from an idea, the conversation is kept with
/// it and resumes where it left off; opened on its own, the first message is the
/// idea, and a finished conversation can be saved as a new idea.
struct QualificationView: View {
    /// The idea this conversation belongs to, when there is one.
    var ideaID: String?
    /// Called after "Save as an idea" creates and links a new idea.
    var onIdeaCreated: ((Idea) -> Void)?

    @Environment(\.dismiss) private var dismiss
    @Environment(IdeasStore.self) private var store
    @State private var session: QualificationSession?
    @State private var reply = ""
    @State private var sending = false
    @State private var starting = false
    @State private var error: APIError?
    @State private var aiKey: AIKeyStatus?
    @State private var savingIdea = false
    @FocusState private var focused: Bool

    /// Waiting for the founder to describe the idea (no idea, no session yet).
    private var needsIdeaText: Bool { ideaID == nil && session == nil && !starting }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 12) {
                        intro
                        if let session {
                            ForEach(Array(session.transcript.enumerated()), id: \.offset) { _, message in
                                Bubble(text: message.content, mine: message.role == "user")
                            }
                            if sending { TypingBubble() }
                            if session.isComplete {
                                ScoreCard(session: session)
                                if !session.founderFit.isEmpty { FounderFitCard(session: session) }
                                if session.ideaId == nil, onIdeaCreated != nil { saveAsIdea(session) }
                            }
                        } else if starting {
                            TypingBubble()
                        }
                        if let error { errorView(error) }
                        Color.clear.frame(height: 1).id("bottom")
                    }
                    .padding(Theme.gutter)
                    .frame(maxWidth: 720)
                    .frame(maxWidth: .infinity)
                }
                .keyboardDismissOnScroll()
                .onChange(of: session?.transcript.count) { scrollToBottom(proxy) }
                .onChange(of: sending) { scrollToBottom(proxy) }
            }
            .screenBackground()
            .safeAreaInset(edge: .bottom) {
                if needsIdeaText || (session.map { !$0.isComplete } ?? false) {
                    composer
                }
            }
            .navigationTitle("Idea guide")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .task { await resumeOrStart() }
        }
    }

    // MARK: Pieces

    private var intro: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Think it through").font(.title3.weight(.semibold))
            Text(needsIdeaText
                 ? "Describe the idea in your own words. The guide will dig into the market, where you fit, and what to test first."
                 : "Talk it through like you would with a sharp friend. The guide checks the market as you go and scores the idea once there's enough to go on.")
                .font(.subheadline)
                .foregroundStyle(Theme.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.bottom, 8)
    }

    private var composer: some View {
        HStack(alignment: .bottom, spacing: 10) {
            TextField(needsIdeaText ? "What's the idea?" : "Reply to the guide", text: $reply, axis: .vertical)
                .lineLimit(1...6)
                .focused($focused)
                .composerField()
                .onSubmit(send)
                .accessibilityIdentifier("guideReply")
            SendButton(label: "Send", disabled: reply.trimmed.isEmpty || sending || starting, action: send)
        }
        .padding(.horizontal, Theme.gutter)
        .padding(.vertical, 10)
    }

    @ViewBuilder
    private func errorView(_ error: APIError) -> some View {
        if error == .needsAIKey {
            VStack(alignment: .leading, spacing: 10) {
                Label("The guide runs on your OpenAI key", systemImage: "key")
                    .font(.headline)
                Text("Add your key once and Manifest uses it for the guide and your documents. You pay OpenAI directly for what you use.")
                    .font(.subheadline)
                    .foregroundStyle(Theme.secondaryText)
                NavigationLink {
                    AIKeyView(status: $aiKey)
                } label: {
                    Text("Add your OpenAI key").fontWeight(.semibold)
                }
                .glassButtonStyle(prominent: true)
            }
            .card()
            .onChange(of: aiKey?.configured) { _, configured in
                if configured == true { self.error = nil; Task { await resumeOrStart() } }
            }
        } else {
            ErrorBanner(message: error.localizedDescription) {
                self.error = nil
                Task { await resumeOrStart() }
            }
        }
    }

    private func saveAsIdea(_ session: QualificationSession) -> some View {
        PrimaryButton(title: "Save as an idea", symbol: "lightbulb", isLoading: savingIdea) {
            Task { await createIdea(from: session) }
        }
        .padding(.top, 4)
    }

    private func scrollToBottom(_ proxy: ScrollViewProxy) {
        withAnimation(Theme.spring) { proxy.scrollTo("bottom", anchor: .bottom) }
    }

    // MARK: Actions

    /// Opens the idea's unfinished conversation if there is one, else starts a new one.
    private func resumeOrStart() async {
        guard session == nil, let ideaID else { return }
        starting = true
        defer { starting = false }
        do {
            let open = try await API.qualificationSessions()
                .filter { $0.ideaId == ideaID && !$0.isComplete }
                .max { ($0.updatedAt ?? "") < ($1.updatedAt ?? "") }
            if let open {
                session = open
            } else {
                session = try await API.startQualification(ideaId: ideaID, text: "")
            }
            focused = true
        } catch let failure as APIError {
            if failure != .cancelled { error = failure }
        } catch {
            self.error = .server(error.localizedDescription)
        }
    }

    private func send() {
        let text = reply.trimmed
        guard !text.isEmpty, !sending, !starting else { return }
        if needsIdeaText { return startFromText(text) }
        guard let current = session else { return }
        reply = ""
        sending = true
        error = nil
        session?.transcript.append(QualificationMessage(role: "user", content: text))
        Task {
            do {
                let next = try await API.continueQualification(sessionId: current.id, message: text)
                withAnimation(Theme.spring) { session = next }
                if next.isComplete { Haptics.success() }
            } catch {
                // Nothing was saved: take the message back and keep the reply.
                self.error = (error as? APIError) ?? .server(error.localizedDescription)
                session?.transcript.removeLast()
                reply = text
            }
            sending = false
        }
    }

    private func startFromText(_ text: String) {
        reply = ""
        starting = true
        error = nil
        Task {
            do {
                session = try await API.startQualification(ideaId: nil, text: text)
            } catch {
                self.error = (error as? APIError) ?? .server(error.localizedDescription)
                reply = text
            }
            starting = false
        }
    }

    private func createIdea(from session: QualificationSession) async {
        savingIdea = true
        defer { savingIdea = false }
        let text = session.initialIdeaText.trimmed
        let title = String((text.split(whereSeparator: { ".!?\n".contains($0) }).first.map(String.init) ?? text).prefix(80)).trimmed
        do {
            let idea = try await store.create(title: title.isEmpty ? "New idea" : title, description: text)
            self.session = try await API.linkQualification(sessionId: session.id, ideaId: idea.ideaId)
            Haptics.success()
            dismiss()
            onIdeaCreated?(idea)
        } catch {
            self.error = (error as? APIError) ?? .server(error.localizedDescription)
        }
    }
}

// MARK: Conversation

struct Bubble: View {
    let text: String
    let mine: Bool

    var body: some View {
        HStack {
            if mine { Spacer(minLength: 48) }
            Text(inlineMarkdown: text)
                .font(.body)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .foregroundStyle(mine ? .white : Theme.ink)
                .tint(mine ? .white : Theme.accent)
                .background(
                    mine ? AnyShapeStyle(Theme.accent.gradient) : AnyShapeStyle(Theme.surface),
                    in: .rect(cornerRadius: 20, style: .continuous)
                )
                .overlay {
                    if !mine {
                        RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 0.5)
                    }
                }
                .textSelection(.enabled)
            if !mine { Spacer(minLength: 48) }
        }
        .transition(.move(edge: mine ? .trailing : .leading).combined(with: .opacity))
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("\(mine ? "You" : "Guide"): \(text)"))
    }
}

struct TypingBubble: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var phase = 0.0

    var body: some View {
        HStack(spacing: 5) {
            ForEach(0..<3) { i in
                Circle()
                    .fill(Theme.tertiaryText)
                    .frame(width: 7, height: 7)
                    .opacity(reduceMotion ? 0.6 : 0.35 + 0.65 * abs(sin(phase + Double(i) * 0.6)))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .background(Theme.surface, in: .capsule)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.linear(duration: 1.2).repeatForever(autoreverses: false)) { phase = .pi }
        }
        .accessibilityElement()
        .accessibilityLabel("The guide is thinking")
    }
}

// MARK: Results

private struct ScoreCard: View {
    let session: QualificationSession
    @ScaledMetric(relativeTo: .title) private var ring: CGFloat = 84

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .center, spacing: 18) {
                ZStack {
                    Circle().stroke(Theme.hairline, lineWidth: 8)
                    Circle()
                        .trim(from: 0, to: CGFloat(session.qualificationScore ?? 0) / 100)
                        .stroke(Theme.accent.gradient, style: StrokeStyle(lineWidth: 8, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                    Text("\(session.qualificationScore ?? 0)")
                        .font(.system(.title, design: .rounded, weight: .bold))
                        .monospacedDigit()
                }
                .frame(width: ring, height: ring)
                .accessibilityElement()
                .accessibilityLabel("Score \(session.qualificationScore ?? 0) out of 100")
                VStack(alignment: .leading, spacing: 4) {
                    Text("Where it stands").eyebrowStyle()
                    Text(verdict).font(.title3.weight(.semibold))
                }
            }
            if let explanation = session.qualificationExplanation?.nilIfEmpty {
                Text(explanation).font(.subheadline).foregroundStyle(.primary.opacity(0.85))
            }
            let factors: [(String, Int?)] = [
                ("Market need", session.ideaMarketNeed), ("Feasibility", session.ideaFeasibility),
                ("Defensibility", session.ideaDefensibility), ("Revenue", session.ideaRevenuePotential),
            ]
            ForEach(factors, id: \.0) { name, value in
                if let value {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(name).font(.caption.weight(.semibold))
                            Spacer()
                            Text("\(value)/10").font(.caption.monospacedDigit()).foregroundStyle(Theme.secondaryText)
                        }
                        ProgressView(value: Double(value), total: 10).tint(Theme.accent)
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(name): \(value) out of 10")
                }
            }
            if let competition = session.ideaCompetition?.nilIfEmpty {
                detail("Competition", competition, symbol: "person.3")
            }
            if let risks = session.ideaRisks?.nilIfEmpty {
                detail("Risks to test", risks, symbol: "exclamationmark.triangle", tint: Theme.warning)
            }
            Text("A starting point from your conversation, not a verdict on the idea.")
                .font(.caption)
                .foregroundStyle(Theme.tertiaryText)
        }
        .card(padding: 20)
        .padding(.top, 8)
    }

    private func detail(_ title: String, _ text: String, symbol: String, tint: Color = Theme.accent) -> some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.caption.weight(.semibold))
                Text(text).font(.subheadline)
            }
        } icon: {
            Image(systemName: symbol).foregroundStyle(tint)
        }
    }

    /// The same bands as the web app (80 / 60 / 40), worded as where the case stands.
    private var verdict: String {
        switch session.qualificationScore ?? 0 {
        case 80...: "A strong case so far"
        case 60..<80: "Promising, with open questions"
        case 40..<60: "Worth sharpening"
        default: "Early. Keep exploring."
        }
    }
}

private struct FounderFitCard: View {
    let session: QualificationSession

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("Founder fit", systemImage: "person.crop.circle.badge.checkmark")
                .font(.headline)
            ForEach(session.founderFit, id: \.label) { item in
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.label).eyebrowStyle()
                    Text(item.value).font(.subheadline)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .card(padding: 20)
    }
}
