import type { CloudApiConfig } from "./apiPoolService"

export interface ApiAccountGroup {
  key: string
  name: string
  provider: string
  category: CloudApiConfig["category"]
  accounts: CloudApiConfig[]
}

const ACCOUNT_SUFFIX = /\s*·\s*\d+$/

/** Rows that share a credential pool; custom rows only share an endpoint. */
export function apiAccountGroupKey(api: CloudApiConfig): string {
  if (api.provider !== "custom") return `provider:${api.provider}`
  const endpoint = api.endpoint?.trim().toLowerCase().replace(/\/+$/, "")
  if (endpoint) return `custom:endpoint:${endpoint}`
  return `custom:name:${api.name.trim().toLowerCase()}`
}

export function groupApiAccounts(apis: CloudApiConfig[]): ApiAccountGroup[] {
  const groups = new Map<string, ApiAccountGroup>()
  for (const api of apis) {
    const key = apiAccountGroupKey(api)
    const existing = groups.get(key)
    if (existing) {
      existing.accounts.push(api)
      continue
    }
    groups.set(key, {
      key,
      name: api.name,
      provider: api.provider,
      category: api.category,
      accounts: [api],
    })
  }

  const list = [...groups.values()]
  for (const group of list) {
    group.accounts.sort((a, b) => a.priority - b.priority)
    group.name = group.accounts[0].name.replace(ACCOUNT_SUFFIX, "")
  }
  return list.sort(
    (a, b) => a.accounts[0].priority - b.accounts[0].priority,
  )
}
