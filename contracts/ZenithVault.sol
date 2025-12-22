// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {FHESafeMath} from "confidential-contracts-v91/contracts/utils/FHESafeMath.sol";
import {MockETH} from "./MockETH.sol";
import {MockUSDT} from "./MockUSDT.sol";

interface IConfidentialToken {
    function confidentialTransferFrom(
        address from,
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external returns (euint64 transferred);

    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64 transferred);

    function confidentialTransfer(address to, euint64 amount) external returns (euint64 transferred);

    function confidentialBalanceOf(address account) external view returns (euint64);
}

contract ZenithVault is ZamaEthereumConfig {
    using FHESafeMath for euint64;

    MockETH public immutable meth;
    MockUSDT public immutable musdt;

    uint64 public constant METH_AIRDROP = 5_000_000;
    uint64 public constant MUSDT_AIRDROP = 10_000_000_000;

    mapping(address => bool) public hasClaimed;
    mapping(address => euint64) private stakedMeth;
    mapping(address => euint64) private stakedMusdt;

    event Claimed(address indexed user, uint64 methAmount, uint64 musdtAmount);
    event Staked(address indexed user, address indexed token, euint64 amount);
    event Withdrawn(address indexed user, address indexed token, euint64 amount);

    constructor(address methAddress, address musdtAddress) {
        require(methAddress != address(0) && musdtAddress != address(0), "Invalid token");
        meth = MockETH(methAddress);
        musdt = MockUSDT(musdtAddress);
    }

    function claimAirdrop() external {
        require(!hasClaimed[msg.sender], "Already claimed");
        hasClaimed[msg.sender] = true;

        meth.mint(msg.sender, METH_AIRDROP);
        musdt.mint(msg.sender, MUSDT_AIRDROP);

        emit Claimed(msg.sender, METH_AIRDROP, MUSDT_AIRDROP);
    }

    function stakeMeth(externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        _stakeToken(IConfidentialToken(address(meth)), stakedMeth, encryptedAmount, inputProof);
    }

    function stakeMusdt(externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        _stakeToken(IConfidentialToken(address(musdt)), stakedMusdt, encryptedAmount, inputProof);
    }

    function withdrawMeth(externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        _withdrawToken(IConfidentialToken(address(meth)), stakedMeth, encryptedAmount, inputProof);
    }

    function withdrawMusdt(externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        _withdrawToken(IConfidentialToken(address(musdt)), stakedMusdt, encryptedAmount, inputProof);
    }

    function getWalletBalances(address user) external view returns (euint64 methBalance, euint64 musdtBalance) {
        methBalance = meth.confidentialBalanceOf(user);
        musdtBalance = musdt.confidentialBalanceOf(user);
    }

    function getStakedBalances(address user) external view returns (euint64 methStaked, euint64 musdtStaked) {
        methStaked = stakedMeth[user];
        musdtStaked = stakedMusdt[user];
    }

    function _stakeToken(
        IConfidentialToken token,
        mapping(address => euint64) storage stakeStore,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) private {
        // Token enforces operator permissions, so the caller must set this contract as an operator before staking.
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        FHE.allow(amount, address(token));
        FHE.allowThis(amount);
        euint64 moved = token.confidentialTransferFrom(msg.sender, address(this), amount);
        ( , euint64 updated) = stakeStore[msg.sender].tryIncrease(moved);

        stakeStore[msg.sender] = updated;
        FHE.allowThis(updated);
        FHE.allow(updated, msg.sender);
        FHE.allowThis(moved);
        FHE.allow(moved, msg.sender);

        emit Staked(msg.sender, address(token), moved);
    }

    function _withdrawToken(
        IConfidentialToken token,
        mapping(address => euint64) storage stakeStore,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) private {
        euint64 requested = FHE.fromExternal(encryptedAmount, inputProof);
        (ebool allowed, euint64 updated) = stakeStore[msg.sender].tryDecrease(requested);
        euint64 payout = FHE.select(allowed, requested, FHE.asEuint64(0));

        stakeStore[msg.sender] = updated;
        FHE.allowThis(updated);
        FHE.allow(updated, msg.sender);
        FHE.allowThis(payout);
        FHE.allow(payout, msg.sender);
        FHE.allow(payout, address(this));
        FHE.allow(payout, address(token));

        token.confidentialTransfer(msg.sender, payout);
        emit Withdrawn(msg.sender, address(token), payout);
    }
}
