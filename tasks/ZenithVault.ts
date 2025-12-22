import { FhevmType } from "@fhevm/hardhat-plugin";
import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

const TOKEN_MAP = {
  meth: { task: "stakeMeth", withdraw: "withdrawMeth", label: "mETH" },
  musdt: { task: "stakeMusdt", withdraw: "withdrawMusdt", label: "mUSDT" },
} as const;

async function getVault(hre: any) {
  const vaultDeployment = await hre.deployments.get("ZenithVault");
  const vault = await hre.ethers.getContractAt("ZenithVault", vaultDeployment.address);
  return { vault, vaultAddress: vaultDeployment.address };
}

task("vault:address", "Print deployed ZenithVault address").setAction(async (_args: TaskArguments, hre) => {
  const { vaultAddress } = await getVault(hre);
  console.log(`ZenithVault: ${vaultAddress}`);
});

task("vault:claim", "Claim faucet funds for mETH and mUSDT").setAction(async (_args: TaskArguments, hre) => {
  const { vault } = await getVault(hre);
  const [signer] = await hre.ethers.getSigners();
  const tx = await vault.connect(signer).claimAirdrop();
  console.log(`Sending claim tx: ${tx.hash}`);
  await tx.wait();
  console.log("Airdrop claimed");
});

task("vault:set-operator", "Allow the vault to move your confidential tokens")
  .addParam("token", "Token to approve: meth | musdt | both")
  .setAction(async (args: TaskArguments, hre) => {
    const { vaultAddress } = await getVault(hre);
    const token = (args.token as string).toLowerCase();
    const targets = token === "both" ? ["MockETH", "MockUSDT"] : token === "meth" ? ["MockETH"] : ["MockUSDT"];
    const [signer] = await hre.ethers.getSigners();
    const until = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;

    for (const name of targets) {
      const deployment = await hre.deployments.get(name);
      const contract = await hre.ethers.getContractAt(name, deployment.address);
      const tx = await contract.connect(signer).setOperator(vaultAddress, until);
      console.log(`Set operator for ${name} -> ${vaultAddress}, tx: ${tx.hash}`);
      await tx.wait();
    }
  });

task("vault:stake", "Stake encrypted tokens into the vault")
  .addParam("token", "Token to stake: meth | musdt")
  .addParam("amount", "Amount with token decimals (uint64)")
  .setAction(async (args: TaskArguments, hre) => {
    const symbol = (args.token as string).toLowerCase();
    const choice = TOKEN_MAP[symbol as keyof typeof TOKEN_MAP];
    if (!choice) {
      throw new Error("token must be meth or musdt");
    }
    const value = parseInt(args.amount as string, 10);
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error("amount must be a positive integer");
    }

    await hre.fhevm.initializeCLIApi();
    const { vault, vaultAddress } = await getVault(hre);
    const [signer] = await hre.ethers.getSigners();

    const encryptedInput = await hre.fhevm.createEncryptedInput(vaultAddress, signer.address).add64(value).encrypt();
    const tx = await vault
      .connect(signer)
      [choice.task](encryptedInput.handles[0], encryptedInput.inputProof);
    console.log(`Stake tx: ${tx.hash}`);
    await tx.wait();
    console.log(`Staked ${value} of ${choice.label}`);
  });

task("vault:withdraw", "Withdraw staked tokens")
  .addParam("token", "Token to withdraw: meth | musdt")
  .addParam("amount", "Amount with token decimals (uint64)")
  .setAction(async (args: TaskArguments, hre) => {
    const symbol = (args.token as string).toLowerCase();
    const choice = TOKEN_MAP[symbol as keyof typeof TOKEN_MAP];
    if (!choice) {
      throw new Error("token must be meth or musdt");
    }
    const value = parseInt(args.amount as string, 10);
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error("amount must be a positive integer");
    }

    await hre.fhevm.initializeCLIApi();
    const { vault, vaultAddress } = await getVault(hre);
    const [signer] = await hre.ethers.getSigners();

    const encryptedInput = await hre.fhevm.createEncryptedInput(vaultAddress, signer.address).add64(value).encrypt();
    const tx = await vault
      .connect(signer)
      [choice.withdraw](encryptedInput.handles[0], encryptedInput.inputProof);
    console.log(`Withdraw tx: ${tx.hash}`);
    await tx.wait();
    console.log(`Requested withdrawal of ${value} ${choice.label}`);
  });

task("vault:balances", "Decrypt wallet and staked balances")
  .addOptionalParam("address", "Address to inspect; defaults to first signer")
  .setAction(async (args: TaskArguments, hre) => {
    await hre.fhevm.initializeCLIApi();
    const [signer] = await hre.ethers.getSigners();
    const target = args.address ? (args.address as string) : signer.address;
    const { vault, vaultAddress } = await getVault(hre);
    const methDeployment = await hre.deployments.get("MockETH");
    const musdtDeployment = await hre.deployments.get("MockUSDT");

    const [walletMeth, walletMusdt] = await vault.getWalletBalances(target);
    const [stakedMeth, stakedMusdt] = await vault.getStakedBalances(target);

    const clearWalletMeth = await hre.fhevm.userDecryptEuint(
      FhevmType.euint64,
      walletMeth,
      methDeployment.address,
      signer,
    );
    const clearWalletMusdt = await hre.fhevm.userDecryptEuint(
      FhevmType.euint64,
      walletMusdt,
      musdtDeployment.address,
      signer,
    );
    const clearStakedMeth = await hre.fhevm.userDecryptEuint(FhevmType.euint64, stakedMeth, vaultAddress, signer);
    const clearStakedMusdt = await hre.fhevm.userDecryptEuint(FhevmType.euint64, stakedMusdt, vaultAddress, signer);

    console.log(`Wallet balances for ${target}`);
    console.log(`  mETH : encrypted=${walletMeth} clear=${clearWalletMeth}`);
    console.log(`  mUSDT: encrypted=${walletMusdt} clear=${clearWalletMusdt}`);
    console.log("Staked balances");
    console.log(`  mETH : encrypted=${stakedMeth} clear=${clearStakedMeth}`);
    console.log(`  mUSDT: encrypted=${stakedMusdt} clear=${clearStakedMusdt}`);
  });
