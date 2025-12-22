import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy, execute, log } = hre.deployments;

  const meth = await deploy("MockETH", {
    from: deployer,
    args: [deployer],
    log: true,
  });

  const musdt = await deploy("MockUSDT", {
    from: deployer,
    args: [deployer],
    log: true,
  });

  const vault = await deploy("ZenithVault", {
    from: deployer,
    args: [meth.address, musdt.address],
    log: true,
  });

  await execute("MockETH", { from: deployer, log: true }, "updateMinter", vault.address);
  await execute("MockUSDT", { from: deployer, log: true }, "updateMinter", vault.address);

  log(`MockETH:   ${meth.address}`);
  log(`MockUSDT:  ${musdt.address}`);
  log(`ZenithVault: ${vault.address}`);
};
export default func;
func.id = "deploy_zenith_vault"; // id required to prevent reexecution
func.tags = ["ZenithVault"];
