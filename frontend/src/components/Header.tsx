import { ConnectButton } from '@rainbow-me/rainbowkit';
import '../styles/Header.css';

export function Header() {
  return (
    <header className="header">
      <div className="brand">
        <div className="brand-mark">Z</div>
        <div>
          <p className="eyebrow small">Zenith Finance</p>
          <h2>FHE staking vault</h2>
        </div>
      </div>
      <ConnectButton />
    </header>
  );
}
