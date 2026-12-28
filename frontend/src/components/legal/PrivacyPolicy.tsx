export default function PrivacyPolicy() {
  return (
    <div className="max-w-content mx-auto px-lg py-xl">
      <h1 className="text-3xl font-display font-semibold text-text-primary mb-6">Privacy Policy</h1>
      <p className="text-text-muted font-body text-sm mb-8">Effective date: December 2026</p>

      <div className="space-y-8 font-body text-text-secondary leading-relaxed">
        <section>
          <h2 className="text-xl font-display font-semibold text-text-primary mb-3">What We Collect</h2>
          <p>The game has no accounts and never asks for your name, email address or any other personal details.</p>
        </section>

        <section>
          <h2 className="text-xl font-display font-semibold text-text-primary mb-3">Saved Progress</h2>
          <p>
            Your progress and settings are saved by your browser on your own device and are never sent to us. Clearing
            this site&apos;s data in your browser removes them.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-display font-semibold text-text-primary mb-3">Hosting, Fonts &amp; itch.io</h2>
          <p>
            The site is hosted on Cloudflare, which processes technical details of each visit, such as IP address and
            browser type, to deliver and protect the site. Fonts on the website are loaded from Google Fonts, so your
            browser also contacts Google. The home page shows a small box from itch.io, which may set its own cookies
            when it loads. We do not use analytics, advertising or tracking services.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-display font-semibold text-text-primary mb-3">Data Sharing</h2>
          <p>We hold no player data, so we have none to sell or share.</p>
        </section>

        <section>
          <h2 className="text-xl font-display font-semibold text-text-primary mb-3">Contact</h2>
          <p>
            For questions about this policy, contact <span className="text-accent">privacy@arcanefamiliars.game</span>{' '}
            (placeholder).
          </p>
        </section>
      </div>
    </div>
  );
}
