import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { MockETH, MockUSDT, ZenithVault } from "../types";

type Signers = {
  deployer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
};

async function deployFixture() {
  const [deployer, alice] = await ethers.getSigners();

  const MethFactory = await ethers.getContractFactory("MockETH");
  const MusdtFactory = await ethers.getContractFactory("MockUSDT");
  const VaultFactory = await ethers.getContractFactory("ZenithVault");

  const meth = (await MethFactory.deploy(deployer.address)) as MockETH;
  const musdt = (await MusdtFactory.deploy(deployer.address)) as MockUSDT;
  const vault = (await VaultFactory.deploy(await meth.getAddress(), await musdt.getAddress())) as ZenithVault;

  await meth.updateMinter(await vault.getAddress());
  await musdt.updateMinter(await vault.getAddress());

  return { deployer, alice, meth, musdt, vault, vaultAddress: await vault.getAddress() };
}

describe("ZenithVault", function () {
  let signers: Signers;

  before(async function () {
    if (!fhevm.isMock) {
      this.skip();
    }
    const [deployer, alice] = await ethers.getSigners();
    signers = { deployer, alice };
  });

  it("claims encrypted faucet balances once", async function () {
    const { vault, meth, musdt } = await loadFixture(deployFixture);

    const methBefore = await meth.confidentialBalanceOf(signers.alice.address);
    const musdtBefore = await musdt.confidentialBalanceOf(signers.alice.address);
    const clearMethBefore =
      methBefore === ethers.ZeroHash
        ? 0
        : await fhevm.userDecryptEuint(FhevmType.euint64, methBefore, await meth.getAddress(), signers.alice);
    const clearMusdtBefore =
      musdtBefore === ethers.ZeroHash
        ? 0
        : await fhevm.userDecryptEuint(FhevmType.euint64, musdtBefore, await musdt.getAddress(), signers.alice);
    expect(clearMethBefore).to.eq(0);
    expect(clearMusdtBefore).to.eq(0);

    await vault.connect(signers.alice).claimAirdrop();

    const methAfter = await meth.confidentialBalanceOf(signers.alice.address);
    const musdtAfter = await musdt.confidentialBalanceOf(signers.alice.address);

    const clearMethAfter = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      methAfter,
      await meth.getAddress(),
      signers.alice,
    );
    const clearMusdtAfter = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      musdtAfter,
      await musdt.getAddress(),
      signers.alice,
    );

    expect(clearMethAfter).to.eq(await vault.METH_AIRDROP());
    expect(clearMusdtAfter).to.eq(await vault.MUSDT_AIRDROP());
    await expect(vault.connect(signers.alice).claimAirdrop()).to.be.revertedWith("Already claimed");
  });

  it("stakes and withdraws mETH confidentially", async function () {
    const { vault, meth, vaultAddress } = await loadFixture(deployFixture);
    const expiry = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;

    await vault.connect(signers.alice).claimAirdrop();
    await meth.connect(signers.alice).setOperator(vaultAddress, expiry);

    const stakeAmount = 1_000_000;
    const encryptedStake = await fhevm.createEncryptedInput(vaultAddress, signers.alice.address).add64(stakeAmount).encrypt();
    await vault.connect(signers.alice).stakeMeth(encryptedStake.handles[0], encryptedStake.inputProof);

    const staked = await vault.getStakedBalances(signers.alice.address);
    const clearStaked = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      staked[0],
      vaultAddress,
      signers.alice,
    );
    expect(clearStaked).to.eq(stakeAmount);

    const withdrawAmount = 400_000;
    const encryptedWithdraw = await fhevm
      .createEncryptedInput(vaultAddress, signers.alice.address)
      .add64(withdrawAmount)
      .encrypt();
    await vault.connect(signers.alice).withdrawMeth(encryptedWithdraw.handles[0], encryptedWithdraw.inputProof);

    const stakedAfter = await vault.getStakedBalances(signers.alice.address);
    const clearStakedAfter = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      stakedAfter[0],
      vaultAddress,
      signers.alice,
    );
    expect(clearStakedAfter).to.eq(stakeAmount - withdrawAmount);

    const walletBalance = await meth.confidentialBalanceOf(signers.alice.address);
    const clearWallet = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      walletBalance,
      await meth.getAddress(),
      signers.alice,
    );
    const expectedWallet = (await vault.METH_AIRDROP()) - BigInt(stakeAmount) + BigInt(withdrawAmount);
    expect(clearWallet).to.eq(expectedWallet);
  });
});
