import { getDefaultConfig } from '@rainbow-me/rainbowkit';
import { sepolia } from 'wagmi/chains';

export const config = getDefaultConfig({
  appName: 'Zenith Finance',
  projectId: 'c8a7d30fd1de4bfe8e4ad6dcb1ee5b6b',
  chains: [sepolia],
  ssr: false,
});
