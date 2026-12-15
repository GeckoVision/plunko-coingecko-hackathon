/**
 * The Borsh types a Jupiter v6 route plan is made of, copied from the program's on-chain IDL
 * (account C88XWfp26heEmDkmfSzeXP7Fd7GQJ2j9dDTUsyiZbUTa, fetched 6 Dec 2026). Only the types a
 * RoutePlanStep reaches are kept. tests/trade-guard.test.ts checks this table equals the same
 * types in tests/fixtures/jupiter/jupiter-v6-idl.json, so a stale copy fails a test.
 * Generated; do not edit by hand.
 */

export type IdlType =
  | string
  | { defined: { name: string } }
  | { vec: IdlType }
  | { option: IdlType }
  | { array: [IdlType, number] };
export type IdlField = { name: string; type: IdlType };
export type IdlTypeDef =
  | { kind: "struct"; fields: IdlField[] }
  | { kind: "enum"; variants: { name: string; fields?: IdlField[] }[] };

export const JUPITER_ROUTE_TYPES: Record<string, IdlTypeDef> = {
 "RoutePlanStep": {
  "kind": "struct",
  "fields": [
   {
    "name": "swap",
    "type": {
     "defined": {
      "name": "Swap"
     }
    }
   },
   {
    "name": "percent",
    "type": "u8"
   },
   {
    "name": "input_index",
    "type": "u8"
   },
   {
    "name": "output_index",
    "type": "u8"
   }
  ]
 },
 "Swap": {
  "kind": "enum",
  "variants": [
   {
    "name": "Saber"
   },
   {
    "name": "SaberAddDecimalsDeposit"
   },
   {
    "name": "SaberAddDecimalsWithdraw"
   },
   {
    "name": "TokenSwap"
   },
   {
    "name": "Sencha"
   },
   {
    "name": "Step"
   },
   {
    "name": "Cropper"
   },
   {
    "name": "Raydium"
   },
   {
    "name": "Crema",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Lifinity"
   },
   {
    "name": "Mercurial"
   },
   {
    "name": "Cykura"
   },
   {
    "name": "Serum",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "MarinadeDeposit"
   },
   {
    "name": "MarinadeUnstake"
   },
   {
    "name": "Aldrin",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "AldrinV2",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "Whirlpool",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Invariant",
    "fields": [
     {
      "name": "x_to_y",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Meteora"
   },
   {
    "name": "GooseFX"
   },
   {
    "name": "DeltaFi",
    "fields": [
     {
      "name": "stable",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Balansol"
   },
   {
    "name": "MarcoPolo",
    "fields": [
     {
      "name": "x_to_y",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Dradex",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "LifinityV2"
   },
   {
    "name": "RaydiumClmm"
   },
   {
    "name": "Openbook",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "Phoenix",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "Symmetry",
    "fields": [
     {
      "name": "from_token_id",
      "type": "u64"
     },
     {
      "name": "to_token_id",
      "type": "u64"
     }
    ]
   },
   {
    "name": "TokenSwapV2"
   },
   {
    "name": "HeliumTreasuryManagementRedeemV0"
   },
   {
    "name": "StakeDexStakeWrappedSol"
   },
   {
    "name": "StakeDexSwapViaStake",
    "fields": [
     {
      "name": "bridge_stake_seed",
      "type": "u32"
     }
    ]
   },
   {
    "name": "GooseFXV2"
   },
   {
    "name": "Perps"
   },
   {
    "name": "PerpsAddLiquidity"
   },
   {
    "name": "PerpsRemoveLiquidity"
   },
   {
    "name": "MeteoraDlmm"
   },
   {
    "name": "OpenBookV2",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "RaydiumClmmV2"
   },
   {
    "name": "StakeDexPrefundWithdrawStakeAndDepositStake",
    "fields": [
     {
      "name": "bridge_stake_seed",
      "type": "u32"
     }
    ]
   },
   {
    "name": "Clone",
    "fields": [
     {
      "name": "pool_index",
      "type": "u8"
     },
     {
      "name": "quantity_is_input",
      "type": "bool"
     },
     {
      "name": "quantity_is_collateral",
      "type": "bool"
     }
    ]
   },
   {
    "name": "SanctumS",
    "fields": [
     {
      "name": "src_lst_value_calc_accs",
      "type": "u8"
     },
     {
      "name": "dst_lst_value_calc_accs",
      "type": "u8"
     },
     {
      "name": "src_lst_index",
      "type": "u32"
     },
     {
      "name": "dst_lst_index",
      "type": "u32"
     }
    ]
   },
   {
    "name": "SanctumSAddLiquidity",
    "fields": [
     {
      "name": "lst_value_calc_accs",
      "type": "u8"
     },
     {
      "name": "lst_index",
      "type": "u32"
     }
    ]
   },
   {
    "name": "SanctumSRemoveLiquidity",
    "fields": [
     {
      "name": "lst_value_calc_accs",
      "type": "u8"
     },
     {
      "name": "lst_index",
      "type": "u32"
     }
    ]
   },
   {
    "name": "RaydiumCP"
   },
   {
    "name": "WhirlpoolSwapV2",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     },
     {
      "name": "remaining_accounts_info",
      "type": {
       "option": {
        "defined": {
         "name": "RemainingAccountsInfo"
        }
       }
      }
     }
    ]
   },
   {
    "name": "OneIntro"
   },
   {
    "name": "PumpWrappedBuy"
   },
   {
    "name": "PumpWrappedSell"
   },
   {
    "name": "PerpsV2"
   },
   {
    "name": "PerpsV2AddLiquidity"
   },
   {
    "name": "PerpsV2RemoveLiquidity"
   },
   {
    "name": "MoonshotWrappedBuy"
   },
   {
    "name": "MoonshotWrappedSell"
   },
   {
    "name": "StabbleStableSwap"
   },
   {
    "name": "StabbleWeightedSwap"
   },
   {
    "name": "Obric",
    "fields": [
     {
      "name": "x_to_y",
      "type": "bool"
     }
    ]
   },
   {
    "name": "FoxBuyFromEstimatedCost"
   },
   {
    "name": "FoxClaimPartial",
    "fields": [
     {
      "name": "is_y",
      "type": "bool"
     }
    ]
   },
   {
    "name": "SolFi",
    "fields": [
     {
      "name": "is_quote_to_base",
      "type": "bool"
     }
    ]
   },
   {
    "name": "SolayerDelegateNoInit"
   },
   {
    "name": "SolayerUndelegateNoInit"
   },
   {
    "name": "TokenMill",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "DaosFunBuy"
   },
   {
    "name": "DaosFunSell"
   },
   {
    "name": "ZeroFi"
   },
   {
    "name": "StakeDexWithdrawWrappedSol"
   },
   {
    "name": "VirtualsBuy"
   },
   {
    "name": "VirtualsSell"
   },
   {
    "name": "Perena",
    "fields": [
     {
      "name": "in_index",
      "type": "u8"
     },
     {
      "name": "out_index",
      "type": "u8"
     }
    ]
   },
   {
    "name": "PumpSwapBuy"
   },
   {
    "name": "PumpSwapSell"
   },
   {
    "name": "Gamma"
   },
   {
    "name": "MeteoraDlmmSwapV2",
    "fields": [
     {
      "name": "remaining_accounts_info",
      "type": {
       "defined": {
        "name": "RemainingAccountsInfo"
       }
      }
     }
    ]
   },
   {
    "name": "Woofi"
   },
   {
    "name": "MeteoraDammV2"
   },
   {
    "name": "MeteoraDynamicBondingCurveSwap"
   },
   {
    "name": "StabbleStableSwapV2"
   },
   {
    "name": "StabbleWeightedSwapV2"
   },
   {
    "name": "RaydiumLaunchlabBuy",
    "fields": [
     {
      "name": "share_fee_rate",
      "type": "u64"
     }
    ]
   },
   {
    "name": "RaydiumLaunchlabSell",
    "fields": [
     {
      "name": "share_fee_rate",
      "type": "u64"
     }
    ]
   },
   {
    "name": "BoopdotfunWrappedBuy"
   },
   {
    "name": "BoopdotfunWrappedSell"
   },
   {
    "name": "Plasma",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "GoonFi",
    "fields": [
     {
      "name": "is_bid",
      "type": "bool"
     },
     {
      "name": "blacklist_bump",
      "type": "u8"
     }
    ]
   },
   {
    "name": "HumidiFi",
    "fields": [
     {
      "name": "swap_id",
      "type": "u64"
     },
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "MeteoraDynamicBondingCurveSwapWithRemainingAccounts"
   },
   {
    "name": "TesseraV",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "PumpWrappedBuyV2"
   },
   {
    "name": "PumpWrappedSellV2"
   },
   {
    "name": "PumpSwapBuyV2"
   },
   {
    "name": "PumpSwapSellV2"
   },
   {
    "name": "Heaven",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "SolFiV2",
    "fields": [
     {
      "name": "is_quote_to_base",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Aquifer"
   },
   {
    "name": "PumpWrappedBuyV3"
   },
   {
    "name": "PumpWrappedSellV3"
   },
   {
    "name": "PumpSwapBuyV3"
   },
   {
    "name": "PumpSwapSellV3"
   },
   {
    "name": "JupiterLendDeposit"
   },
   {
    "name": "JupiterLendRedeem"
   },
   {
    "name": "DefiTuna",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     },
     {
      "name": "remaining_accounts_info",
      "type": {
       "option": {
        "defined": {
         "name": "RemainingAccountsInfo"
        }
       }
      }
     }
    ]
   },
   {
    "name": "AlphaQ",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "RaydiumV2"
   },
   {
    "name": "SarosDlmm",
    "fields": [
     {
      "name": "swap_for_y",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Futarchy",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "MeteoraDammV2WithRemainingAccounts"
   },
   {
    "name": "Obsidian"
   },
   {
    "name": "WhaleStreet",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "DynamicV1",
    "fields": [
     {
      "name": "candidate_swaps",
      "type": {
       "vec": {
        "defined": {
         "name": "CandidateSwap"
        }
       }
      }
     },
     {
      "name": "best_position",
      "type": {
       "option": "u8"
      }
     }
    ]
   },
   {
    "name": "PumpWrappedBuyV4"
   },
   {
    "name": "PumpWrappedSellV4"
   },
   {
    "name": "CarrotIssue"
   },
   {
    "name": "CarrotRedeem"
   },
   {
    "name": "Manifest",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "BisonFi",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "HumidiFiV2",
    "fields": [
     {
      "name": "swap_id",
      "type": "u64"
     },
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "PerenaStar",
    "fields": [
     {
      "name": "is_mint",
      "type": "bool"
     }
    ]
   },
   {
    "name": "JupiterRfqV2",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     },
     {
      "name": "fill_data",
      "type": "bytes"
     }
    ]
   },
   {
    "name": "GoonFiV2",
    "fields": [
     {
      "name": "is_bid",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Scorch",
    "fields": [
     {
      "name": "swap_id",
      "type": "u128"
     }
    ]
   },
   {
    "name": "VaultLiquidUnstake",
    "fields": [
     {
      "name": "lst_amounts",
      "type": {
       "array": [
        "u64",
        5
       ]
      }
     },
     {
      "name": "seed",
      "type": "u64"
     }
    ]
   },
   {
    "name": "XOrca"
   },
   {
    "name": "Quantum",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "WhaleStreetV2",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     },
     {
      "name": "auth_amount_in",
      "type": "u64"
     },
     {
      "name": "auth",
      "type": "u64"
     }
    ]
   },
   {
    "name": "Riptide",
    "fields": [
     {
      "name": "amount_is_token_a",
      "type": "bool"
     }
    ]
   },
   {
    "name": "RunnerRodeo"
   },
   {
    "name": "TaurusFi",
    "fields": [
     {
      "name": "is_base_in",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Omnipair"
   },
   {
    "name": "MSwap"
   },
   {
    "name": "Hylo",
    "fields": [
     {
      "name": "swap_type",
      "type": {
       "defined": {
        "name": "HyloSwapType"
       }
      }
     }
    ]
   },
   {
    "name": "VoltrDeposit"
   },
   {
    "name": "VoltrWithdraw"
   },
   {
    "name": "SanctumSV2",
    "fields": [
     {
      "name": "src_lst_value_calc_accs",
      "type": "u8"
     },
     {
      "name": "dst_lst_value_calc_accs",
      "type": "u8"
     },
     {
      "name": "src_lst_index",
      "type": "u32"
     },
     {
      "name": "dst_lst_index",
      "type": "u32"
     }
    ]
   },
   {
    "name": "LemmingsFi",
    "fields": [
     {
      "name": "is_base_in",
      "type": "bool"
     }
    ]
   },
   {
    "name": "ScaleVmmBuy"
   },
   {
    "name": "ScaleVmmSell"
   },
   {
    "name": "ScaleAmmBuy"
   },
   {
    "name": "ScaleAmmSell"
   },
   {
    "name": "BisonFiV2",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Trends"
   },
   {
    "name": "HumaDeposit"
   },
   {
    "name": "HumaInstantWithdraw"
   },
   {
    "name": "Kipseli",
    "fields": [
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "DynamicV2",
    "fields": [
     {
      "name": "candidate_swaps",
      "type": {
       "vec": {
        "defined": {
         "name": "CandidateSwapWithBps"
        }
       }
      }
     },
     {
      "name": "max_split_quote_calls",
      "type": "u8"
     },
     {
      "name": "max_split_candidates",
      "type": "u8"
     }
    ]
   },
   {
    "name": "PumpSwapBuyV3WithCashbackClaim"
   },
   {
    "name": "PumpSwapSellV3WithCashbackClaim"
   },
   {
    "name": "PumpWrappedBuyV4WithCashbackClaim"
   },
   {
    "name": "PumpWrappedSellV4WithCashbackClaim"
   },
   {
    "name": "GoonFiV3",
    "fields": [
     {
      "name": "is_bid",
      "type": "bool"
     }
    ]
   },
   {
    "name": "PumpWrappedBuyV5",
    "fields": [
     {
      "name": "claim_cashback",
      "type": "bool"
     }
    ]
   },
   {
    "name": "PumpWrappedSellV5",
    "fields": [
     {
      "name": "claim_cashback",
      "type": "bool"
     }
    ]
   },
   {
    "name": "ZeroFiSwapV2"
   },
   {
    "name": "BisonFiPredict",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "BisonFiPredictSide"
       }
      }
     },
     {
      "name": "is_buy",
      "type": "bool"
     }
    ]
   },
   {
    "name": "ByrealDynamicV3"
   },
   {
    "name": "Flux",
    "fields": [
     {
      "name": "swap_id",
      "type": "u64"
     },
     {
      "name": "base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "VaultLiquidSellLst"
   },
   {
    "name": "VaultLiquidBuyLst",
    "fields": [
     {
      "name": "lst_amount",
      "type": "u64"
     }
    ]
   },
   {
    "name": "KipseliV2",
    "fields": [
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Deriverse",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     },
     {
      "name": "instr_id",
      "type": "u32"
     }
    ]
   },
   {
    "name": "Hadron",
    "fields": [
     {
      "name": "is_x",
      "type": "bool"
     }
    ]
   },
   {
    "name": "BinaryFi"
   },
   {
    "name": "Metric",
    "fields": [
     {
      "name": "zero_for_one",
      "type": "bool"
     }
    ]
   },
   {
    "name": "JupiterLendDexSwap",
    "fields": [
     {
      "name": "swap0to1",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Gatorswap",
    "fields": [
     {
      "name": "base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Flint",
    "fields": [
     {
      "name": "is_global",
      "type": "bool"
     },
     {
      "name": "taker_buy",
      "type": "bool"
     }
    ]
   },
   {
    "name": "Denali",
    "fields": [
     {
      "name": "base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "PerenaStarV2Deposit"
   },
   {
    "name": "PerenaStarV2WithdrawFromExternal",
    "fields": [
     {
      "name": "external_liquidity_source",
      "type": "u8"
     }
    ]
   },
   {
    "name": "SanctumSols",
    "fields": [
     {
      "name": "swap_type",
      "type": {
       "defined": {
        "name": "SanctumSolsSwapType"
       }
      }
     }
    ]
   },
   {
    "name": "HyloV2",
    "fields": [
     {
      "name": "swap_type",
      "type": {
       "defined": {
        "name": "HyloSwapType"
       }
      }
     }
    ]
   },
   {
    "name": "SanctumPamm"
   },
   {
    "name": "Archer",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "TrenchWrappedBuy"
   },
   {
    "name": "TrenchWrappedSell"
   },
   {
    "name": "BisonFiMarketBacked",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "TesseraVV2",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "Stableswap"
   },
   {
    "name": "BinaryFiV2"
   },
   {
    "name": "KipseliV3",
    "fields": [
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "PerenaStarV2TrancheDeposit",
    "fields": [
     {
      "name": "kind",
      "type": {
       "defined": {
        "name": "PerenaTrancheKind"
       }
      }
     }
    ]
   },
   {
    "name": "PerenaStarV2TrancheWithdrawFromExternal",
    "fields": [
     {
      "name": "kind",
      "type": {
       "defined": {
        "name": "PerenaTrancheKind"
       }
      }
     },
     {
      "name": "external_liquidity_source",
      "type": {
       "option": "u8"
      }
     }
    ]
   },
   {
    "name": "Quay",
    "fields": [
     {
      "name": "sell_base",
      "type": "bool"
     }
    ]
   },
   {
    "name": "HumidiFiRouter",
    "fields": [
     {
      "name": "claimed_ms",
      "type": "u64"
     },
     {
      "name": "seed_rng",
      "type": {
       "array": [
        "u8",
        32
       ]
      }
     },
     {
      "name": "token",
      "type": {
       "array": [
        "u8",
        16
       ]
      }
     },
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "HumidiFiRouterV2",
    "fields": [
     {
      "name": "router_id",
      "type": "u64"
     },
     {
      "name": "claimed_ms",
      "type": "u64"
     },
     {
      "name": "seed_rng",
      "type": {
       "array": [
        "u8",
        32
       ]
      }
     },
     {
      "name": "token",
      "type": {
       "array": [
        "u8",
        16
       ]
      }
     },
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "PumpWrappedBuyV6",
    "fields": [
     {
      "name": "claim_cashback",
      "type": "bool"
     },
     {
      "name": "allow_partial_fill",
      "type": "bool"
     }
    ]
   },
   {
    "name": "HyloRouter"
   },
   {
    "name": "Memefun",
    "fields": [
     {
      "name": "quote_to_base",
      "type": "bool"
     }
    ]
   },
   {
    "name": "HumidiFiRouterV3",
    "fields": [
     {
      "name": "router_id",
      "type": "u64"
     },
     {
      "name": "generation",
      "type": "u64"
     },
     {
      "name": "minted",
      "type": "u64"
     },
     {
      "name": "expiry",
      "type": "u64"
     },
     {
      "name": "seed_rng",
      "type": {
       "array": [
        "u8",
        32
       ]
      }
     },
     {
      "name": "token",
      "type": {
       "array": [
        "u8",
        16
       ]
      }
     },
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "PumpWrappedBuyV7",
    "fields": [
     {
      "name": "allow_partial_fill",
      "type": "bool"
     },
     {
      "name": "close_user_volume_accumulator",
      "type": "bool"
     }
    ]
   },
   {
    "name": "PumpWrappedSellV6",
    "fields": [
     {
      "name": "close_user_volume_accumulator",
      "type": "bool"
     }
    ]
   },
   {
    "name": "PumpSwapBuyV4",
    "fields": [
     {
      "name": "close_user_volume_accumulator",
      "type": "bool"
     }
    ]
   },
   {
    "name": "PumpSwapSellV4",
    "fields": [
     {
      "name": "close_user_volume_accumulator",
      "type": "bool"
     }
    ]
   },
   {
    "name": "ZeroFiSwapV3"
   },
   {
    "name": "DenaliV2",
    "fields": [
     {
      "name": "base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "QuantumV2",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "DrFraudsworthSolBuy"
   },
   {
    "name": "DrFraudsworthSolSell",
    "fields": [
     {
      "name": "is_zig",
      "type": "bool"
     }
    ]
   },
   {
    "name": "DrFraudsworthSplBuy"
   },
   {
    "name": "DrFraudsworthSplSell"
   },
   {
    "name": "DrFraudsworthVaultConvert"
   },
   {
    "name": "BisonFiMarketBackedV2",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "GoonFiV4",
    "fields": [
     {
      "name": "is_bid",
      "type": "bool"
     }
    ]
   },
   {
    "name": "BisonFiMarketBackedV3",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "KipseliV4",
    "fields": [
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "ScorchV2",
    "fields": [
     {
      "name": "swap_id",
      "type": "u128"
     }
    ]
   },
   {
    "name": "TesseraVV3",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "QuantumV3",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "MeteoraDlmmPro",
    "fields": [
     {
      "name": "remaining_accounts_info",
      "type": {
       "defined": {
        "name": "RemainingAccountsInfo"
       }
      }
     }
    ]
   },
   {
    "name": "HyloRouterV2"
   },
   {
    "name": "BinaryFiV3"
   },
   {
    "name": "HadronV2",
    "fields": [
     {
      "name": "is_x",
      "type": "bool"
     }
    ]
   },
   {
    "name": "ObsidianV2"
   },
   {
    "name": "RiptideV2",
    "fields": [
     {
      "name": "amount_is_token_a",
      "type": "bool"
     }
    ]
   },
   {
    "name": "BinaryFiV4"
   },
   {
    "name": "LendReferralDepositUnderlying"
   },
   {
    "name": "LendReferralRedeemToUnderlying"
   },
   {
    "name": "LendReferralDepositFToken"
   },
   {
    "name": "LendReferralRedeemToFToken"
   }
  ]
 },
 "Side": {
  "kind": "enum",
  "variants": [
   {
    "name": "Bid"
   },
   {
    "name": "Ask"
   }
  ]
 },
 "RemainingAccountsInfo": {
  "kind": "struct",
  "fields": [
   {
    "name": "slices",
    "type": {
     "vec": {
      "defined": {
       "name": "RemainingAccountsSlice"
      }
     }
    }
   }
  ]
 },
 "RemainingAccountsSlice": {
  "kind": "struct",
  "fields": [
   {
    "name": "accounts_type",
    "type": "u8"
   },
   {
    "name": "length",
    "type": "u8"
   }
  ]
 },
 "CandidateSwap": {
  "kind": "enum",
  "variants": [
   {
    "name": "HumidiFi",
    "fields": [
     {
      "name": "swap_id",
      "type": "u64"
     },
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "TesseraV",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "HumidiFiV2",
    "fields": [
     {
      "name": "swap_id",
      "type": "u64"
     },
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "RaydiumV2"
   },
   {
    "name": "RaydiumClmm"
   },
   {
    "name": "Whirlpool",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "ZeroFi"
   },
   {
    "name": "BisonFiV2",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "GoonFiV2",
    "fields": [
     {
      "name": "is_bid",
      "type": "bool"
     }
    ]
   },
   {
    "name": "GoonFiV3",
    "fields": [
     {
      "name": "is_bid",
      "type": "bool"
     }
    ]
   },
   {
    "name": "WhirlpoolV2",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     },
     {
      "name": "remaining_accounts_info",
      "type": {
       "option": {
        "defined": {
         "name": "RemainingAccountsInfo"
        }
       }
      }
     }
    ]
   },
   {
    "name": "ZeroFiSwapV2"
   },
   {
    "name": "BisonFiMarketBacked",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "RaydiumClmmV2"
   },
   {
    "name": "TesseraVV2",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   },
   {
    "name": "HumidiFiRouter",
    "fields": [
     {
      "name": "claimed_ms",
      "type": "u64"
     },
     {
      "name": "seed_rng",
      "type": {
       "array": [
        "u8",
        32
       ]
      }
     },
     {
      "name": "token",
      "type": {
       "array": [
        "u8",
        16
       ]
      }
     },
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "HumidiFiRouterV2",
    "fields": [
     {
      "name": "router_id",
      "type": "u64"
     },
     {
      "name": "claimed_ms",
      "type": "u64"
     },
     {
      "name": "seed_rng",
      "type": {
       "array": [
        "u8",
        32
       ]
      }
     },
     {
      "name": "token",
      "type": {
       "array": [
        "u8",
        16
       ]
      }
     },
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "HumidiFiRouterV3",
    "fields": [
     {
      "name": "router_id",
      "type": "u64"
     },
     {
      "name": "generation",
      "type": "u64"
     },
     {
      "name": "minted",
      "type": "u64"
     },
     {
      "name": "expiry",
      "type": "u64"
     },
     {
      "name": "seed_rng",
      "type": {
       "array": [
        "u8",
        32
       ]
      }
     },
     {
      "name": "token",
      "type": {
       "array": [
        "u8",
        16
       ]
      }
     },
     {
      "name": "is_base_to_quote",
      "type": "bool"
     }
    ]
   },
   {
    "name": "ZeroFiSwapV3"
   },
   {
    "name": "BisonFiMarketBackedV2",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "GoonFiV4",
    "fields": [
     {
      "name": "is_bid",
      "type": "bool"
     }
    ]
   },
   {
    "name": "BisonFiMarketBackedV3",
    "fields": [
     {
      "name": "a_to_b",
      "type": "bool"
     }
    ]
   },
   {
    "name": "TesseraVV3",
    "fields": [
     {
      "name": "side",
      "type": {
       "defined": {
        "name": "Side"
       }
      }
     }
    ]
   }
  ]
 },
 "HyloSwapType": {
  "kind": "enum",
  "variants": [
   {
    "name": "MintStable"
   },
   {
    "name": "RedeemStable"
   },
   {
    "name": "MintLever"
   },
   {
    "name": "RedeemLever"
   },
   {
    "name": "SwapStableToLever"
   },
   {
    "name": "SwapLeverToStable"
   },
   {
    "name": "StabilityPoolDeposit"
   },
   {
    "name": "StabilityPoolWithdraw"
   }
  ]
 },
 "CandidateSwapWithBps": {
  "kind": "struct",
  "fields": [
   {
    "name": "candidate_swap",
    "type": {
     "defined": {
      "name": "CandidateSwap"
     }
    }
   },
   {
    "name": "bps",
    "type": "u32"
   }
  ]
 },
 "BisonFiPredictSide": {
  "kind": "enum",
  "variants": [
   {
    "name": "Yes"
   },
   {
    "name": "No"
   }
  ]
 },
 "SanctumSolsSwapType": {
  "kind": "enum",
  "variants": [
   {
    "name": "Mint"
   },
   {
    "name": "Claim"
   },
   {
    "name": "ClaimHolding"
   }
  ]
 },
 "PerenaTrancheKind": {
  "kind": "enum",
  "variants": [
   {
    "name": "Junior"
   },
   {
    "name": "Senior"
   }
  ]
 }
};
