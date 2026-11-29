/* Marketing copy is authored and reviewed as English content, then localized
   through the content pipeline rather than the runtime UI catalogue. */
/* eslint-disable i18next/no-literal-string */
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Camera,
  Image as ImageIcon,
  Languages,
  MessageSquare,
  Mic,
  ShieldCheck,
  Sparkles,
  Telescope,
  Waves,
  Zap,
} from 'lucide-react';
import { useDocumentTitle } from '~/hooks';
import MarketingLayout from './MarketingLayout';

const LANGUAGES = [
  'हिन्दी',
  'বাংলা',
  'मराठी',
  'తెలుగు',
  'தமிழ்',
  'ગુજરાતી',
  'ಕನ್ನಡ',
  'മലയാളം',
  'ਪੰਜਾਬੀ',
  'ଓଡ଼ିଆ',
  'অসমীয়া',
  'اردو',
  'मैथिली',
  'ᱥᱟᱱᱛᱟᱲᱤ',
  'کٲشُر',
];

const CAPABILITIES = [
  {
    icon: MessageSquare,
    title: 'Ask anything',
    body: 'Answers, explanations and drafts in the language you think in — not a translation of English.',
  },
  {
    icon: Camera,
    title: 'Reads what you show it',
    body: 'Photos, receipts, screenshots and handwritten notes. Ask a question about the image and get an answer about that image.',
  },
  {
    icon: ImageIcon,
    title: 'Creates images',
    body: 'Photoreal, illustration, anime, 3D or a logo — any size, with a reference image to edit.',
  },
  {
    icon: Waves,
    title: 'Talks with you',
    body: 'Speak naturally and interrupt any time. Diya answers in a natural Indian voice.',
  },
  {
    icon: Telescope,
    title: 'Researches deeply',
    body: 'Multi-step research with sources, so you can check the answer instead of trusting it.',
  },
  {
    icon: ShieldCheck,
    title: 'Private by design',
    body: 'Your chats are yours. Training on your data is opt-in, and you can change it any time.',
  },
];

const FAQ = [
  {
    q: 'Is there a free plan?',
    a: 'Yes. The free plan is free for life and includes chat, vision, voice and image generation with daily limits. No card needed.',
  },
  {
    q: 'Which languages are supported?',
    a: 'The 15 most-spoken Indian languages, including Hindi, Bengali, Marathi, Telugu, Tamil, Gujarati, Kannada, Malayalam, Punjabi, Odia, Assamese, Urdu, Maithili, Santali and Kashmiri. Urdu and Kashmiri read right to left.',
  },
  {
    q: 'How does the student plan work?',
    a: 'Pro Student is half the price of Pro. Verify with a college or personal email and a student ID, and the discount unlocks automatically after the email code.',
  },
  {
    q: 'Can I use it on my phone?',
    a: 'Yes. Baanzon works in the browser on any phone, and the Android app is available from Google Play.',
  },
];

export default function PublicLanding() {
  useDocumentTitle('Baanzon Chat — AI in your language');

  return (
    <MarketingLayout>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-40 h-[34rem] bg-[radial-gradient(60%_60%_at_50%_20%,rgb(var(--brand-celadon)/0.22),transparent_70%)]"
        />
        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 py-16 lg:grid-cols-[1.05fr_0.95fr] lg:py-24">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-border-light bg-surface-secondary px-3 py-1 text-xs font-medium text-text-secondary">
              <span className="size-1.5 rounded-full bg-brand-celadon" aria-hidden="true" />
              Built in India, for India
            </span>
            <h1 className="font-display mt-6 text-5xl leading-[1.02] tracking-tight text-text-primary sm:text-6xl lg:text-7xl">
              Ask anything.
              <br />
              In your language.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-text-secondary">
              Baanzon Chat reads your photos and documents, answers in 15 Indian languages, speaks
              back in a natural voice, and creates images — all in one place. Free to start.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-full bg-surface-submit px-6 py-3 text-sm font-medium text-text-inverted transition-colors hover:bg-surface-submit-hover"
              >
                Start free
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link
                to="/plans"
                className="inline-flex items-center gap-2 rounded-full border border-border-medium px-6 py-3 text-sm font-medium text-text-primary transition-colors hover:bg-surface-hover"
              >
                See pricing
              </Link>
            </div>
            <p className="mt-5 text-xs text-text-secondary">
              No credit card · Free forever plan · 15 Indian languages
            </p>
          </div>

          {/* Product preview */}
          <div className="relative">
            <div
              aria-hidden="true"
              className="absolute -inset-6 rounded-[2.5rem] bg-[radial-gradient(70%_70%_at_60%_30%,rgb(var(--brand-celadon)/0.18),transparent_70%)]"
            />
            <div className="relative rounded-[1.75rem] border border-border-light bg-surface-secondary p-4 shadow-[var(--shadow-card)] sm:p-5">
              <div className="flex items-center justify-between border-b border-border-light pb-3">
                <div className="flex items-center gap-2">
                  <span className="grid size-7 place-items-center rounded-full bg-brand-celadon/20">
                    <span className="size-2 rounded-full bg-brand-celadon" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-medium">Diya</span>
                </div>
                <span className="rounded-full border border-border-light px-2 py-0.5 text-[11px] text-text-secondary">
                  हिन्दी · Vision
                </span>
              </div>
              <div className="space-y-3 pt-4 text-sm leading-6">
                <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-surface-submit px-4 py-2.5 text-text-inverted">
                  इस तस्वीर में क्या है?
                </p>
                <p className="w-fit max-w-[90%] rounded-2xl rounded-bl-md border border-border-light bg-surface-primary px-4 py-2.5">
                  यह एक लाल सेब है, लकड़ी की मेज़ पर रखा हुआ। पृष्ठभूमि में धुंधली रोशनी है।
                </p>
                <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-text-secondary">
                  <span className="rounded-full border border-border-light px-2 py-1">
                    Image read
                  </span>
                  <span className="rounded-full border border-border-light px-2 py-1">हिन्दी</span>
                  <span className="rounded-full border border-border-light px-2 py-1">
                    Read aloud
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Languages */}
      <section className="border-y border-border-light bg-surface-primary-alt">
        <div className="mx-auto max-w-6xl px-5 py-8">
          <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
            <Languages className="size-4" aria-hidden="true" />
            15 Indian languages
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {LANGUAGES.map((language) => (
              <span
                key={language}
                className="rounded-full border border-border-light bg-surface-primary px-3 py-1.5 text-sm text-text-primary"
              >
                {language}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Capabilities */}
      <section id="capabilities" className="mx-auto max-w-6xl px-5 py-20">
        <div className="max-w-2xl">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
            One assistant, not five apps
          </p>
          <h2 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
            Everything you ask for, in one place.
          </h2>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map(({ icon: Icon, title, body }) => (
            <div
              key={title}
              className="rounded-2xl border border-border-light bg-surface-secondary p-6 transition-colors hover:border-border-medium"
            >
              <Icon className="size-5 text-text-secondary" aria-hidden="true" />
              <h3 className="mt-4 text-base font-medium">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-text-secondary">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Why it feels different */}
      <section className="border-y border-border-light bg-surface-primary-alt">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 lg:grid-cols-3">
          {[
            {
              icon: Zap,
              title: 'Answers at conversation speed',
              body: 'Routing picks the right model per message, so a quick question stays quick and a hard one gets the deeper model.',
            },
            {
              icon: Mic,
              title: 'Voice that feels like a call',
              body: 'Speak, interrupt, and hear a natural Indian voice. Diya keeps the thread instead of resetting every turn.',
            },
            {
              icon: Sparkles,
              title: 'One prompt, the right tool',
              body: 'Ask for an image, a summary or research in plain words. Baanzon chooses the tool and shows you what it used.',
            },
          ].map(({ icon: Icon, title, body }) => (
            <div key={title}>
              <Icon className="size-5 text-brand-celadon" aria-hidden="true" />
              <h3 className="mt-4 text-lg font-medium">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-text-secondary">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing preview */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
              Simple pricing
            </p>
            <h2 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
              Start free. Upgrade when it earns it.
            </h2>
          </div>
          <Link
            to="/plans"
            className="inline-flex items-center gap-1 text-sm font-medium text-accent-primary hover:underline"
          >
            Compare all plans
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {[
            {
              name: 'Free',
              price: '₹0',
              note: 'forever',
              body: 'Chat, vision, voice and images with daily limits.',
            },
            {
              name: 'Pro',
              price: '₹999',
              note: '/ month',
              body: 'Higher limits, reasoning models and deep research.',
              featured: true,
            },
            {
              name: 'Pro Student',
              price: '₹499',
              note: '/ month',
              body: 'All of Pro at half price for verified students.',
            },
          ].map((plan) => (
            <div
              key={plan.name}
              className={
                plan.featured
                  ? 'rounded-2xl border border-accent-primary bg-surface-primary p-6 shadow-[var(--shadow-card)]'
                  : 'rounded-2xl border border-border-light bg-surface-secondary p-6'
              }
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-medium">{plan.name}</h3>
                {plan.featured && (
                  <span className="rounded-full bg-accent-primary/10 px-2 py-0.5 text-[11px] font-medium text-accent-primary">
                    Most popular
                  </span>
                )}
              </div>
              <p className="mt-4 text-3xl tracking-tight">
                {plan.price}
                <span className="ml-1 text-sm font-normal text-text-secondary">{plan.note}</span>
              </p>
              <p className="mt-3 text-sm leading-6 text-text-secondary">{plan.body}</p>
              <Link
                to={plan.name === 'Free' ? '/register' : '/plans'}
                className="mt-6 inline-flex w-full items-center justify-center rounded-full border border-border-medium px-4 py-2.5 text-sm font-medium transition-colors hover:bg-surface-hover"
              >
                {plan.name === 'Free' ? 'Start free' : 'Choose plan'}
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-t border-border-light bg-surface-primary-alt">
        <div className="mx-auto max-w-3xl px-5 py-20">
          <h2 className="font-display text-4xl tracking-tight">Questions, answered.</h2>
          <div className="mt-8 divide-y divide-border-light">
            {FAQ.map((item) => (
              <details key={item.q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-medium">
                  {item.q}
                  <span className="text-text-secondary transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-3 text-sm leading-6 text-text-secondary">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="rounded-[2rem] border border-border-light bg-surface-secondary px-6 py-12 text-center sm:px-12">
          <h2 className="font-display text-4xl tracking-tight sm:text-5xl">
            Your next answer is one message away.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-text-secondary">
            Create a free account and ask in the language you think in. No card, no setup.
          </p>
          <Link
            to="/register"
            className="mt-8 inline-flex items-center gap-2 rounded-full bg-surface-submit px-6 py-3 text-sm font-medium text-text-inverted transition-colors hover:bg-surface-submit-hover"
          >
            Start free
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </MarketingLayout>
  );
}
