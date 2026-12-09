import { chainalysisOracleAbi } from '@lib/abis/chainalysisOracle'
import { mainnetClient } from '@server/viem'
import { Address } from 'viem'

// Legacy Chainalysis sanctions oracle on Ethereum mainnet (stopped updating March 2026).
const DEFAULT_SANCTIONS_ORACLE =
  '0x40C57923924B5c5c5455c48D93317139ADDaC8fb' as const

interface SanctionsApiResponse {
  sanctions?: {
    complete?: boolean
    status?: string | null
  }
}

function parseHttpsBaseUrl(rawUrl: string): string {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    throw new Error('SANCTIONS_API_URL must be a valid https:// URL')
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('SANCTIONS_API_URL must use https://')
  }
  if (parsed.username || parsed.password) {
    throw new Error('SANCTIONS_API_URL must not contain credentials')
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '')
}

async function isSanctionedViaApi(
  wallet: Address,
  apiBaseUrl: string,
): Promise<boolean> {
  const base = parseHttpsBaseUrl(apiBaseUrl)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const headers: Record<string, string> = { Accept: 'application/json' }
    const apiKey = process.env.SANCTIONS_API_KEY?.trim()
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`
    }
    const res = await fetch(
      `${base}/v1/check/${encodeURIComponent(wallet)}?only=sanctions`,
      { headers, signal: controller.signal },
    )
    if (!res.ok) {
      throw new Error(`Sanctions API returned HTTP ${res.status}`)
    }
    const data = (await res.json()) as SanctionsApiResponse
    if (data.sanctions?.complete !== true) {
      throw new Error('Sanctions API returned incomplete screening data')
    }
    const status = data.sanctions?.status
    if (status === 'SANCTIONED') return true
    if (status === 'NONE' || status === 'UNSANCTIONED') return false
    throw new Error('Sanctions API returned an unrecognized status')
  } finally {
    clearTimeout(timer)
  }
}

export async function isSanctioned(wallet: Address) {
  const apiBaseUrl = process.env.SANCTIONS_API_URL?.trim()
  if (apiBaseUrl) {
    return isSanctionedViaApi(wallet, apiBaseUrl)
  }

  const oracleAddress = (process.env.SANCTIONS_ORACLE_ADDRESS?.trim() ||
    DEFAULT_SANCTIONS_ORACLE) as Address
  const walletIsSanctioned = (await mainnetClient.readContract({
    address: oracleAddress,
    abi: chainalysisOracleAbi,
    functionName: 'isSanctioned',
    args: [wallet],
  })) as Promise<boolean>
  return walletIsSanctioned
}
