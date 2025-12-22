// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {ERC7984} from "confidential-contracts-v91/contracts/token/ERC7984/ERC7984.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";

contract MockUSDT is ERC7984, ZamaEthereumConfig {
    address public minter;

    constructor(address initialMinter) ERC7984("mUSDT", "mUSDT", "") {
        require(initialMinter != address(0), "Invalid minter");
        minter = initialMinter;
    }

    modifier onlyMinter() {
        require(msg.sender == minter, "Unauthorized minter");
        _;
    }

    function updateMinter(address newMinter) external onlyMinter {
        require(newMinter != address(0), "Invalid minter");
        minter = newMinter;
    }

    function mint(address to, uint64 amount) external onlyMinter {
        euint64 encryptedAmount = FHE.asEuint64(amount);
        _mint(to, encryptedAmount);
    }
}
