import Nav from '@/components/layout/Nav';
import Footer from '@/components/layout/Footer';
import Hero from '@/components/landing/skybound/Hero';
import Trailer from '@/components/landing/skybound/Trailer';
import Familiars from '@/components/landing/skybound/Familiars';
import ElementSwaps from '@/components/landing/skybound/ElementSwaps';
import Journey from '@/components/landing/skybound/Journey';
import Controls from '@/components/landing/skybound/Controls';
import ItchPage from '@/components/landing/skybound/ItchPage';
import ClosingCall from '@/components/landing/skybound/ClosingCall';

export default function SkyboundLanding(): JSX.Element {
  return (
    <div className="flex min-h-screen flex-col bg-surface-primary">
      <Nav />

      <main className="flex-1">
        <Hero />
        <Trailer />
        <Familiars />
        <ElementSwaps />
        <Journey />
        <Controls />
        <ItchPage />
        <ClosingCall />
      </main>

      <Footer />
    </div>
  );
}
