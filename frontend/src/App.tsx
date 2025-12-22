import { useEffect, useMemo, useState } from 'react';
import { WagmiProvider, useAccount, useReadContract } from 'wagmi';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RainbowKitProvider } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import { Contract, ZeroHash } from 'ethers';

import { config } from './config/wagmi';
import { Header } from './components/Header';
import { useZamaInstance } from './hooks/useZamaInstance';
import { useEthersSigner } from './hooks/useEthersSigner';
import { METH_ADDRESS, MUSDT_ADDRESS, TOKEN_ABI, VAULT_ABI, VAULT_ADDRESS } from './config/contracts';
import './styles/Vault.css';

const queryClient = new QueryClient();

type TokenKey = 'meth' | 'musdt';

const TOKENS: Record<TokenKey, { label: string; address: `0x${string}` }> = {
  meth: { label: 'mETH', address: METH_ADDRESS },
  musdt: { label: 'mUSDT', address: MUSDT_ADDRESS },
};

function VaultExperience() {
  const { address } = useAccount();
  const signer = useEthersSigner();
  const { instance, isLoading: zamaLoading } = useZamaInstance();

  const [stakeInputs, setStakeInputs] = useState<Record<TokenKey, string>>({ meth: '', musdt: '' });
  const [withdrawInputs, setWithdrawInputs] = useState<Record<TokenKey, string>>({ meth: '', musdt: '' });
  const [walletDecrypted, setWalletDecrypted] = useState<Record<TokenKey, string | undefined>>({
    meth: undefined,
    musdt: undefined,
  });
  const [stakedDecrypted, setStakedDecrypted] = useState<Record<TokenKey, string | undefined>>({
    meth: undefined,
    musdt: undefined,
  });
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const hasClaimed = useReadContract({
    address: VAULT_ADDRESS,
    abi: VAULT_ABI,
    functionName: 'hasClaimed',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  const walletBalances = useReadContract({
    address: VAULT_ADDRESS,
    abi: VAULT_ABI,
    functionName: 'getWalletBalances',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  const stakedBalances = useReadContract({
    address: VAULT_ADDRESS,
    abi: VAULT_ABI,
    functionName: 'getStakedBalances',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  const operatorMeth = useReadContract({
    address: METH_ADDRESS,
    abi: TOKEN_ABI,
    functionName: 'isOperator',
    args: address ? [address, VAULT_ADDRESS] : undefined,
    query: { enabled: !!address },
  });

  const operatorMusdt = useReadContract({
    address: MUSDT_ADDRESS,
    abi: TOKEN_ABI,
    functionName: 'isOperator',
    args: address ? [address, VAULT_ADDRESS] : undefined,
    query: { enabled: !!address },
  });

  const formatUnits = (raw?: string) => {
    if (!raw) return '--';
    const numeric = Number(raw);
    if (Number.isNaN(numeric)) return '--';
    return (numeric / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 4 });
  };

  const parsedWalletHandles = useMemo(() => {
    const values = walletBalances.data as readonly string[] | undefined;
    if (!values) return null;
    return { meth: values[0], musdt: values[1] };
  }, [walletBalances.data]);

  const parsedStakedHandles = useMemo(() => {
    const values = stakedBalances.data as readonly string[] | undefined;
    if (!values) return null;
    return { meth: values[0], musdt: values[1] };
  }, [stakedBalances.data]);

  const toMicroUnits = (value: string) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return Math.round(parsed * 1_000_000);
  };

  const runWithToast = async (label: string, action: () => Promise<void>) => {
    try {
      setPendingAction(label);
      setToast(`${label} in progress...`);
      await action();
      setToast(`${label} confirmed`);
    } catch (error) {
      setToast(`${label} failed`);
      console.error(error);
    } finally {
      setPendingAction(null);
    }
  };

  const handleClaim = async () => {
    if (!signer || !address) {
      setToast('Connect your wallet first');
      return;
    }
    await runWithToast('Claim', async () => {
      const resolvedSigner = await signer;
      const vault = new Contract(VAULT_ADDRESS, VAULT_ABI, resolvedSigner);
      const tx = await vault.claimAirdrop();
      await tx.wait();
      await hasClaimed.refetch?.();
      await walletBalances.refetch?.();
    });
  };

  const setOperator = async (token: TokenKey) => {
    if (!signer || !address) {
      setToast('Connect your wallet first');
      return;
    }
    const target = TOKENS[token];
    await runWithToast(`Allow ${target.label}`, async () => {
      const resolvedSigner = await signer;
      const tokenContract = new Contract(target.address, TOKEN_ABI, resolvedSigner);
      const expiry = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
      const tx = await tokenContract.setOperator(VAULT_ADDRESS, expiry);
      await tx.wait();
      token === 'meth' ? await operatorMeth.refetch?.() : await operatorMusdt.refetch?.();
    });
  };

  const handleStakeOrWithdraw = async (token: TokenKey, mode: 'stake' | 'withdraw') => {
    if (!instance || !address || !signer) {
      setToast('Encryption or wallet not ready');
      return;
    }

    const valueInput = mode === 'stake' ? stakeInputs[token] : withdrawInputs[token];
    const parsed = toMicroUnits(valueInput);
    if (!parsed) {
      setToast('Enter a valid amount');
      return;
    }

    await runWithToast(`${mode === 'stake' ? 'Stake' : 'Withdraw'} ${TOKENS[token].label}`, async () => {
      const buffer = instance.createEncryptedInput(VAULT_ADDRESS, address);
      buffer.add64(parsed);
      const encrypted = await buffer.encrypt();

      const resolvedSigner = await signer;
      const vault = new Contract(VAULT_ADDRESS, VAULT_ABI, resolvedSigner);
      const method =
        token === 'meth'
          ? mode === 'stake'
            ? 'stakeMeth'
            : 'withdrawMeth'
          : mode === 'stake'
            ? 'stakeMusdt'
            : 'withdrawMusdt';

      const tx = await vault[method](encrypted.handles[0], encrypted.inputProof);
      await tx.wait();
      await walletBalances.refetch?.();
      await stakedBalances.refetch?.();
    });
  };

  const decryptValues = async (
    source: 'wallet' | 'staked',
    handles: Record<TokenKey, string | undefined>,
    contractAddresses: Record<TokenKey, string>,
  ) => {
    if (!instance || !address || !signer) {
      setToast('Encryption not ready');
      return;
    }
    const available = Object.entries(handles).filter(
      ([, handle]) => handle && handle !== ZeroHash,
    ) as [TokenKey, string][];
    if (!available.length) {
      setToast('Nothing to decrypt yet');
      return;
    }
    setIsDecrypting(true);
    try {
      const resolvedSigner = await signer;
      const keypair = instance.generateKeypair();
      const startTimeStamp = Math.floor(Date.now() / 1000).toString();
      const durationDays = '7';
      const pairs = available.map(([key, handle]) => ({
        handle,
        contractAddress: contractAddresses[key],
      }));
      const contractSet = Array.from(new Set(pairs.map((p) => p.contractAddress)));
      const eip712 = instance.createEIP712(keypair.publicKey, contractSet, startTimeStamp, durationDays);
      const signature = await resolvedSigner.signTypedData(
        eip712.domain,
        { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
        eip712.message,
      );
      const result = await instance.userDecrypt(
        pairs,
        keypair.privateKey,
        keypair.publicKey,
        signature.replace('0x', ''),
        contractSet,
        address,
        startTimeStamp,
        durationDays,
      );

      const mapped: Record<TokenKey, string | undefined> = {
        ...(source === 'wallet' ? walletDecrypted : stakedDecrypted),
      };
      available.forEach(([key, handle]) => {
        mapped[key] = result[handle] ?? '0';
      });
      if (source === 'wallet') {
        setWalletDecrypted(mapped);
      } else {
        setStakedDecrypted(mapped);
      }
      setToast('Decryption finished');
    } catch (error) {
      setToast('Decryption failed');
      console.error(error);
    } finally {
      setIsDecrypting(false);
    }
  };

  return (
    <div className="vault-shell">
      <Header />
      <div className="hero">
        <div>
          <p className="eyebrow">Encrypted staking</p>
          <h1>Manage mETH and mUSDT without revealing balances</h1>
          <p className="lede">
            Claim test liquidity, lock tokens in the vault, and decrypt your balances only when you choose to.
          </p>
        </div>
        <div className="hero-chip">
          <span className="dot" />
          <div>
            <p className="chip-title">Vault address</p>
            <p className="chip-value">{VAULT_ADDRESS}</p>
          </div>
        </div>
      </div>

      <div className="grid two-columns">
        <section className="card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Faucet</p>
              <h3>Claim mETH + mUSDT</h3>
            </div>
            <span className="pill">One-time claim</span>
          </div>
          <p className="muted">Airdrop delivers 5 mETH and 10,000 mUSDT (6 decimals).</p>
          <button
            className="primary"
            disabled={pendingAction !== null || hasClaimed.data === true || !address}
            onClick={handleClaim}
          >
            {hasClaimed.data ? 'Already claimed' : pendingAction === 'Claim' ? 'Claiming...' : 'Claim to vault wallet'}
          </button>
          {zamaLoading && <p className="hint">Initializing encryption SDK...</p>}
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Permissions</p>
              <h3>Allow vault to move tokens</h3>
            </div>
            <span className="pill soft">Operator</span>
          </div>
          <div className="operator-grid">
            {(['meth', 'musdt'] as TokenKey[]).map((key) => {
              const operatorFlag = key === 'meth' ? operatorMeth.data : operatorMusdt.data;
              return (
                <div key={key} className="operator-card">
                  <div>
                    <p className="label">{TOKENS[key].label}</p>
                    <p className="muted">{operatorFlag ? 'Vault approved' : 'Approval required to stake'}</p>
                  </div>
                  <button
                    className="ghost"
                    disabled={pendingAction !== null || operatorFlag === true || !address}
                    onClick={() => setOperator(key)}
                  >
                    {operatorFlag ? 'Ready' : 'Set operator'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <div className="grid two-columns">
        <section className="card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Wallet balances</p>
              <h3>Encrypted holdings</h3>
            </div>
            <button
              className="ghost"
              onClick={() =>
                decryptValues(
                  'wallet',
                  parsedWalletHandles || { meth: undefined, musdt: undefined },
                  { meth: METH_ADDRESS, musdt: MUSDT_ADDRESS },
                )
              }
              disabled={isDecrypting || !parsedWalletHandles}
            >
              {isDecrypting ? 'Decrypting...' : 'Decrypt'}
            </button>
          </div>
          <div className="balance-grid">
            {(['meth', 'musdt'] as TokenKey[]).map((key) => (
              <div key={key} className="balance-card">
                <div className="balance-label">
                  <span className="token-dot" />
                  <p>{TOKENS[key].label}</p>
                </div>
                <p className="muted small">Encrypted</p>
                <p className="mono">{parsedWalletHandles?.[key] || '--'}</p>
                <p className="muted small">Decrypted</p>
                <p className="value">
                  {walletDecrypted[key] ? `${formatUnits(walletDecrypted[key])} ${TOKENS[key].label}` : 'Hidden'}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Vault positions</p>
              <h3>Staked liquidity</h3>
            </div>
            <button
              className="ghost"
              onClick={() =>
                decryptValues(
                  'staked',
                  parsedStakedHandles || { meth: undefined, musdt: undefined },
                  { meth: VAULT_ADDRESS, musdt: VAULT_ADDRESS },
                )
              }
              disabled={isDecrypting || !parsedStakedHandles}
            >
              {isDecrypting ? 'Decrypting...' : 'Decrypt'}
            </button>
          </div>
          <div className="balance-grid">
            {(['meth', 'musdt'] as TokenKey[]).map((key) => (
              <div key={key} className="balance-card">
                <div className="balance-label">
                  <span className="token-dot secondary" />
                  <p>{TOKENS[key].label}</p>
                </div>
                <p className="muted small">Encrypted</p>
                <p className="mono">{parsedStakedHandles?.[key] || '--'}</p>
                <p className="muted small">Decrypted</p>
                <p className="value">
                  {stakedDecrypted[key] ? `${formatUnits(stakedDecrypted[key])} ${TOKENS[key].label}` : 'Hidden'}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid two-columns">
        {(['meth', 'musdt'] as TokenKey[]).map((key) => (
          <section key={key} className="card">
            <div className="card-header">
              <div>
                <p className="eyebrow">{TOKENS[key].label}</p>
                <h3>Stake or withdraw</h3>
              </div>
              <span className="pill soft">6 decimals</span>
            </div>
            <div className="form-grid">
              <div className="field">
                <label>Stake amount</label>
                <input
                  value={stakeInputs[key]}
                  onChange={(e) => setStakeInputs({ ...stakeInputs, [key]: e.target.value })}
                  placeholder="e.g. 1.5"
                />
                <button
                  className="primary"
                  disabled={pendingAction !== null || zamaLoading}
                  onClick={() => handleStakeOrWithdraw(key, 'stake')}
                >
                  {pendingAction?.includes('Stake') ? 'Submitting...' : 'Stake'}
                </button>
              </div>
              <div className="field">
                <label>Withdraw amount</label>
                <input
                  value={withdrawInputs[key]}
                  onChange={(e) => setWithdrawInputs({ ...withdrawInputs, [key]: e.target.value })}
                  placeholder="e.g. 0.3"
                />
                <button
                  className="ghost"
                  disabled={pendingAction !== null || zamaLoading}
                  onClick={() => handleStakeOrWithdraw(key, 'withdraw')}
                >
                  {pendingAction?.includes('Withdraw') ? 'Submitting...' : 'Withdraw'}
                </button>
              </div>
            </div>
            <p className="muted small">
              Encrypted inputs are signed locally via the relayer SDK. Ensure the vault is set as operator before staking.
            </p>
          </section>
        ))}
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function App() {
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider locale="en">
          <VaultExperience />
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

export default App;
