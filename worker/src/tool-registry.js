/**
 * ALEXA Phoenix tool registry.
 *
 * This is the central capability catalogue and policy layer. Entries are
 * intentionally disabled until their provider credentials, adapter and
 * permission checks are configured in the Worker. ChatGPT connector sessions
 * are not credentials for this Worker.
 */
export const TOOL_REGISTRY = Object.freeze([
  { id: "github.read", category: "development", provider: "github", description: "Read repositories, files, issues, pull requests and workflow status.", risk: "read", approval: "none", enabled: false },
  { id: "github.write", category: "development", provider: "github", description: "Create branches, commits, issues and pull requests; edit repository files.", risk: "write", approval: "required", enabled: false },
  { id: "cloudflare.read", category: "infrastructure", provider: "cloudflare", description: "Inspect Workers, deployments, D1, Queues, DNS and service health.", risk: "read", approval: "none", enabled: false },
  { id: "cloudflare.write", category: "infrastructure", provider: "cloudflare", description: "Deploy or change Workers, databases, queues, DNS and configuration.", risk: "critical", approval: "required", enabled: false },
  { id: "browser.research", category: "research", provider: "browser", description: "Search public websites, extract pages and research competitors or markets.", risk: "read", approval: "none", enabled: false },
  { id: "browser.interact", category: "browser", provider: "browser", description: "Use browser sessions to interact with websites and web applications.", risk: "write", approval: "required", enabled: false },
  { id: "gmail.read", category: "communication", provider: "gmail", description: "Search and read authorized email messages.", risk: "read", approval: "none", enabled: false },
  { id: "gmail.send", category: "communication", provider: "gmail", description: "Send email on the user's behalf.", risk: "external", approval: "required", enabled: false },
  { id: "calendar.read", category: "operations", provider: "google_calendar", description: "Read calendar events and availability.", risk: "read", approval: "none", enabled: false },
  { id: "calendar.write", category: "operations", provider: "google_calendar", description: "Create, change or cancel calendar events.", risk: "write", approval: "required", enabled: false },
  { id: "todoist.read", category: "operations", provider: "todoist", description: "Read tasks, projects, labels and due dates.", risk: "read", approval: "none", enabled: false },
  { id: "todoist.write", category: "operations", provider: "todoist", description: "Create, assign, edit or complete project tasks.", risk: "write", approval: "required", enabled: false },
  { id: "notion.read", category: "knowledge", provider: "notion", description: "Search and read authorized workspace pages and databases.", risk: "read", approval: "none", enabled: false },
  { id: "notion.write", category: "knowledge", provider: "notion", description: "Create or update workspace pages and database records.", risk: "write", approval: "required", enabled: false },
  { id: "social.publish", category: "marketing", provider: "social_platforms", description: "Publish approved posts and campaign content to connected social accounts.", risk: "external", approval: "required", enabled: false },
  { id: "ads.manage", category: "marketing", provider: "ad_platforms", description: "Create, pause or change advertising campaigns and budgets.", risk: "financial", approval: "required", enabled: false },
  { id: "analytics.read", category: "analytics", provider: "analytics", description: "Read website, search, campaign and conversion analytics.", risk: "read", approval: "none", enabled: false },
  { id: "crm.read", category: "sales", provider: "crm", description: "Read authorized contacts, companies, leads and pipeline records.", risk: "read", approval: "none", enabled: false },
  { id: "crm.write", category: "sales", provider: "crm", description: "Create or update leads, contacts and sales records.", risk: "write", approval: "required", enabled: false },
  { id: "files.read", category: "knowledge", provider: "file_storage", description: "Search and read authorized documents and files.", risk: "read", approval: "none", enabled: false },
  { id: "files.write", category: "knowledge", provider: "file_storage", description: "Create, move or update documents and files.", risk: "write", approval: "required", enabled: false }
]);

const AGENT_TOOL_POLICIES = Object.freeze({
  "marketing": ["browser.research", "analytics.read", "files.read"],
  "seo": ["browser.research", "analytics.read", "files.read"],
  "content": ["browser.research", "files.read", "files.write"],
  "social-media": ["browser.research", "analytics.read"],
  "engineering": ["github.read", "cloudflare.read", "browser.research", "files.read"],
  "development": ["github.read", "cloudflare.read", "browser.research", "files.read"],
  "research": ["browser.research", "analytics.read", "files.read", "notion.read"],
  "project-management": ["todoist.read", "calendar.read", "notion.read", "files.read"],\n  "customer-support": ["gmail.read", "notion.read", "files.read"],\n  "research": ["browser.research", "analytics.read", "files.read", "notion.read", "gmail.read"],
  "sales": ["crm.read", "browser.research", "files.read"],
  "customer-support": ["gmail.read", "notion.read", "files.read"]
});

export function listTools({ category, includeDisabled = true, env } = {}) {
  const available = {
    github: Boolean(env?.GITHUB_TOKEN),
    cloudflare: Boolean(env?.CLOUDFLARE_API_TOKEN && env?.CLOUDFLARE_ACCOUNT_ID),
    notion: Boolean(env?.NOTION_API_TOKEN),\n    gmail: Boolean(env?.GOOGLE_CLIENT_ID && env?.GOOGLE_CLIENT_SECRET),\n    google_calendar: Boolean(env?.GOOGLE_CLIENT_ID && env?.GOOGLE_CLIENT_SECRET),\n    google: Boolean(env?.GOOGLE_CLIENT_ID && env?.GOOGLE_CLIENT_SECRET)
  };
  return TOOL_REGISTRY.filter(tool =>
    (!category || tool.category === category) &&
    (includeDisabled || (tool.provider in available && available[tool.provider] && tool.id.endsWith(".read")))
  ).map(tool => ({ ...tool, enabled: tool.id.endsWith(".read") && Boolean(available[tool.provider]) }));
}

export function toolsForAgent(agentDivision, env) {
  const key = String(agentDivision || "").toLowerCase();
  const allowed = AGENT_TOOL_POLICIES[key] || ["browser.research", "files.read"];
  return listTools({ env }).filter(tool => allowed.includes(tool.id));
}

/**
 * Enforce policy before any adapter is called.
 * A later execution adapter must call this function and must separately
 * verify an approval record for every non-read action.
 */
export function authorizeTool(toolId, { agentDivision, approved = false } = {}) {
  const tool = TOOL_REGISTRY.find(item => item.id === toolId);
  if (!tool) return { allowed: false, reason: "Unknown tool." };
  if (!tool.enabled) return { allowed: false, reason: "Tool is not connected to this Worker yet." };
  const allowed = toolsForAgent(agentDivision).some(item => item.id === toolId);
  if (!allowed) return { allowed: false, reason: "This agent is not permitted to use this tool." };
  if (tool.approval === "required" && !approved) {
    return { allowed: false, approvalRequired: true, reason: "Human approval is required." };
  }
  return { allowed: true, tool };
}
