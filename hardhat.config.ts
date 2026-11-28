
import hardhatToolboxMochaEthersPlugin from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { configVariable, defineConfig } from "hardhat/config";

/**
 * Hardhat configuration for the Quorum project.
 *
 * Solidity:
 * - Default profile: Solidity 0.8.39
 * - Production profile: Solidity 0.8.39 with optimization enabled
 *
 * Networks:
 * - Local simulated networks for development and testing
 * - Sepolia testnet
 * - Avalanche Fuji testnet (Quorum deployment network)
 */
export default defineConfig({
  // Hardhat plugins
  plugins: [hardhatToolboxMochaEthersPlugin],

  // Solidity compiler configuration
  solidity: {
    profiles: {
      default: {
        version: "0.8.39",
      },

      production: {
        version: "0.8.39",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
    },
  },

  // Network configurations
  networks: {
    // Local Ethereum-compatible development network
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },

    // Local OP-compatible development network
    hardhatOp: {
      type: "edr-simulated",
      chainType: "op",
    },

    // Sepolia testnet
    sepolia: {
      type: "http",
      chainType: "l1",
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },

    // Avalanche Fuji testnet
    avalancheFuji: {
      type: "http",
      chainType: "l1",
      url: configVariable("AVAX_FUJI_RPC_URL"),
      accounts: [configVariable("AVAX_FUJI_PRIVATE_KEY")],
    },
  },
});
