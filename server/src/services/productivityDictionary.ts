export interface SmartAppRule {
  keyword: string;
  category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL';
}

/**
 * Built-in Smart Dictionary of 100+ standard business, engineering, design, and distraction applications.
 * Automatically classifies software so organizations don't have to manually configure hundreds of apps.
 */
export const SMART_PRODUCTIVITY_DICTIONARY: SmartAppRule[] = [
  // --- Development & IDEs ---
  { keyword: 'visual studio code', category: 'PRODUCTIVE' },
  { keyword: 'code.exe', category: 'PRODUCTIVE' },
  { keyword: 'vscode', category: 'PRODUCTIVE' },
  { keyword: 'cursor', category: 'PRODUCTIVE' },
  { keyword: 'windsurf', category: 'PRODUCTIVE' },
  { keyword: 'zed', category: 'PRODUCTIVE' },
  { keyword: 'visual studio', category: 'PRODUCTIVE' },
  { keyword: 'devenv', category: 'PRODUCTIVE' },
  { keyword: 'intellij', category: 'PRODUCTIVE' },
  { keyword: 'idea64', category: 'PRODUCTIVE' },
  { keyword: 'idea.exe', category: 'PRODUCTIVE' },
  { keyword: 'pycharm', category: 'PRODUCTIVE' },
  { keyword: 'webstorm', category: 'PRODUCTIVE' },
  { keyword: 'phpstorm', category: 'PRODUCTIVE' },
  { keyword: 'clion', category: 'PRODUCTIVE' },
  { keyword: 'rider', category: 'PRODUCTIVE' },
  { keyword: 'datagrip', category: 'PRODUCTIVE' },
  { keyword: 'android studio', category: 'PRODUCTIVE' },
  { keyword: 'studio64', category: 'PRODUCTIVE' },
  { keyword: 'xcode', category: 'PRODUCTIVE' },
  { keyword: 'sublime text', category: 'PRODUCTIVE' },
  { keyword: 'sublime_text', category: 'PRODUCTIVE' },
  { keyword: 'atom', category: 'PRODUCTIVE' },
  { keyword: 'notepad++', category: 'PRODUCTIVE' },
  { keyword: 'vim', category: 'PRODUCTIVE' },
  { keyword: 'nvim', category: 'PRODUCTIVE' },
  { keyword: 'neovim', category: 'PRODUCTIVE' },
  { keyword: 'emacs', category: 'PRODUCTIVE' },

  // --- Terminals, Shells & Dev Tools ---
  { keyword: 'windowsterminal', category: 'PRODUCTIVE' },
  { keyword: 'terminal', category: 'PRODUCTIVE' },
  { keyword: 'powershell', category: 'PRODUCTIVE' },
  { keyword: 'pwsh', category: 'PRODUCTIVE' },
  { keyword: 'cmd.exe', category: 'PRODUCTIVE' },
  { keyword: 'command prompt', category: 'PRODUCTIVE' },
  { keyword: 'git bash', category: 'PRODUCTIVE' },
  { keyword: 'mintty', category: 'PRODUCTIVE' },
  { keyword: 'bash', category: 'PRODUCTIVE' },
  { keyword: 'iterm', category: 'PRODUCTIVE' },
  { keyword: 'warp', category: 'PRODUCTIVE' },
  { keyword: 'alacritty', category: 'PRODUCTIVE' },
  { keyword: 'putty', category: 'PRODUCTIVE' },
  { keyword: 'mobaxterm', category: 'PRODUCTIVE' },
  { keyword: 'github desktop', category: 'PRODUCTIVE' },
  { keyword: 'githubdesktop', category: 'PRODUCTIVE' },
  { keyword: 'sourcetree', category: 'PRODUCTIVE' },
  { keyword: 'gitkraken', category: 'PRODUCTIVE' },
  { keyword: 'tortoisegit', category: 'PRODUCTIVE' },
  { keyword: 'docker', category: 'PRODUCTIVE' },
  { keyword: 'postman', category: 'PRODUCTIVE' },
  { keyword: 'insomnia', category: 'PRODUCTIVE' },
  { keyword: 'dbeaver', category: 'PRODUCTIVE' },
  { keyword: 'pgadmin', category: 'PRODUCTIVE' },
  { keyword: 'mysql workbench', category: 'PRODUCTIVE' },
  { keyword: 'mongodb compass', category: 'PRODUCTIVE' },
  { keyword: 'compass.exe', category: 'PRODUCTIVE' },
  { keyword: 'tableplus', category: 'PRODUCTIVE' },
  { keyword: 'navicat', category: 'PRODUCTIVE' },
  { keyword: 'wireshark', category: 'PRODUCTIVE' },
  { keyword: 'fiddler', category: 'PRODUCTIVE' },
  { keyword: 'charles proxy', category: 'PRODUCTIVE' },

  // --- Collaboration & Communication ---
  { keyword: 'slack', category: 'PRODUCTIVE' },
  { keyword: 'teams', category: 'PRODUCTIVE' },
  { keyword: 'zoom', category: 'PRODUCTIVE' },
  { keyword: 'google meet', category: 'PRODUCTIVE' },
  { keyword: 'webex', category: 'PRODUCTIVE' },
  { keyword: 'mattermost', category: 'PRODUCTIVE' },
  { keyword: 'loom', category: 'PRODUCTIVE' },

  // --- Office, Documents & Productivity ---
  { keyword: 'word', category: 'PRODUCTIVE' },
  { keyword: 'winword', category: 'PRODUCTIVE' },
  { keyword: 'excel', category: 'PRODUCTIVE' },
  { keyword: 'powerpnt', category: 'PRODUCTIVE' },
  { keyword: 'powerpoint', category: 'PRODUCTIVE' },
  { keyword: 'outlook', category: 'PRODUCTIVE' },
  { keyword: 'onenote', category: 'PRODUCTIVE' },
  { keyword: 'notion', category: 'PRODUCTIVE' },
  { keyword: 'jira', category: 'PRODUCTIVE' },
  { keyword: 'confluence', category: 'PRODUCTIVE' },
  { keyword: 'trello', category: 'PRODUCTIVE' },
  { keyword: 'asana', category: 'PRODUCTIVE' },
  { keyword: 'linear', category: 'PRODUCTIVE' },
  { keyword: 'clickup', category: 'PRODUCTIVE' },
  { keyword: 'monday.com', category: 'PRODUCTIVE' },
  { keyword: 'basecamp', category: 'PRODUCTIVE' },
  { keyword: 'miro', category: 'PRODUCTIVE' },
  { keyword: 'figjam', category: 'PRODUCTIVE' },
  { keyword: 'obsidian', category: 'PRODUCTIVE' },
  { keyword: 'logseq', category: 'PRODUCTIVE' },
  { keyword: 'todoist', category: 'PRODUCTIVE' },
  { keyword: 'acrobat', category: 'PRODUCTIVE' },
  { keyword: 'foxit', category: 'PRODUCTIVE' },
  { keyword: 'pdf reader', category: 'PRODUCTIVE' },
  { keyword: 'google docs', category: 'PRODUCTIVE' },
  { keyword: 'google sheets', category: 'PRODUCTIVE' },
  { keyword: 'google slides', category: 'PRODUCTIVE' },

  // --- Design & Creative ---
  { keyword: 'figma', category: 'PRODUCTIVE' },
  { keyword: 'adobe xd', category: 'PRODUCTIVE' },
  { keyword: 'photoshop', category: 'PRODUCTIVE' },
  { keyword: 'illustrator', category: 'PRODUCTIVE' },
  { keyword: 'indesign', category: 'PRODUCTIVE' },
  { keyword: 'premiere', category: 'PRODUCTIVE' },
  { keyword: 'after effects', category: 'PRODUCTIVE' },
  { keyword: 'lightroom', category: 'PRODUCTIVE' },
  { keyword: 'canva', category: 'PRODUCTIVE' },
  { keyword: 'blender', category: 'PRODUCTIVE' },
  { keyword: 'sketch', category: 'PRODUCTIVE' },
  { keyword: 'zeplin', category: 'PRODUCTIVE' },

  // --- HR, Finance, ERP & Business Management ---
  { keyword: 'workday', category: 'PRODUCTIVE' },
  { keyword: 'bamboohr', category: 'PRODUCTIVE' },
  { keyword: 'darwinbox', category: 'PRODUCTIVE' },
  { keyword: 'greythr', category: 'PRODUCTIVE' },
  { keyword: 'sap', category: 'PRODUCTIVE' },
  { keyword: 'salesforce', category: 'PRODUCTIVE' },
  { keyword: 'hubspot', category: 'PRODUCTIVE' },
  { keyword: 'zoho', category: 'PRODUCTIVE' },
  { keyword: 'quickbooks', category: 'PRODUCTIVE' },
  { keyword: 'xero', category: 'PRODUCTIVE' },
  { keyword: 'zendesk', category: 'PRODUCTIVE' },
  { keyword: 'freshdesk', category: 'PRODUCTIVE' },
  { keyword: 'intercom', category: 'PRODUCTIVE' },
  { keyword: 'stripe', category: 'PRODUCTIVE' },
  { keyword: 'razorpay', category: 'PRODUCTIVE' },
  { keyword: 'linkedin', category: 'PRODUCTIVE' },
  { keyword: 'naukri', category: 'PRODUCTIVE' },
  { keyword: 'indeed', category: 'PRODUCTIVE' },

  // --- Web Tech & Cloud Portals ---
  { keyword: 'github', category: 'PRODUCTIVE' },
  { keyword: 'gitlab', category: 'PRODUCTIVE' },
  { keyword: 'bitbucket', category: 'PRODUCTIVE' },
  { keyword: 'stackoverflow', category: 'PRODUCTIVE' },
  { keyword: 'stackexchange', category: 'PRODUCTIVE' },
  { keyword: 'aws console', category: 'PRODUCTIVE' },
  { keyword: 'amazon web services', category: 'PRODUCTIVE' },
  { keyword: 'google cloud', category: 'PRODUCTIVE' },
  { keyword: 'azure portal', category: 'PRODUCTIVE' },
  { keyword: 'vercel', category: 'PRODUCTIVE' },
  { keyword: 'netlify', category: 'PRODUCTIVE' },
  { keyword: 'render.com', category: 'PRODUCTIVE' },
  { keyword: 'supabase', category: 'PRODUCTIVE' },
  { keyword: 'firebase', category: 'PRODUCTIVE' },
  { keyword: 'chatgpt', category: 'PRODUCTIVE' },
  { keyword: 'openai', category: 'PRODUCTIVE' },
  { keyword: 'claude.ai', category: 'PRODUCTIVE' },
  { keyword: 'perplexity', category: 'PRODUCTIVE' },
  { keyword: 'deepseek', category: 'PRODUCTIVE' },
  { keyword: 'gemini', category: 'PRODUCTIVE' },
  { keyword: 'copilot', category: 'PRODUCTIVE' },
  { keyword: 'localhost', category: 'PRODUCTIVE' },
  { keyword: '127.0.0.1', category: 'PRODUCTIVE' },
  { keyword: 'steadyrabbit', category: 'PRODUCTIVE' },
  { keyword: 'sr track', category: 'PRODUCTIVE' },

  // --- Gaming & Distraction (UNPRODUCTIVE) ---
  { keyword: 'netflix', category: 'UNPRODUCTIVE' },
  { keyword: 'hulu', category: 'UNPRODUCTIVE' },
  { keyword: 'disney+', category: 'UNPRODUCTIVE' },
  { keyword: 'prime video', category: 'UNPRODUCTIVE' },
  { keyword: 'twitch', category: 'UNPRODUCTIVE' },
  { keyword: 'hotstar', category: 'UNPRODUCTIVE' },
  { keyword: 'crunchyroll', category: 'UNPRODUCTIVE' },
  { keyword: 'youtube', category: 'UNPRODUCTIVE' },
  { keyword: 'tiktok', category: 'UNPRODUCTIVE' },
  { keyword: 'instagram', category: 'UNPRODUCTIVE' },
  { keyword: 'facebook', category: 'UNPRODUCTIVE' },
  { keyword: 'reddit', category: 'UNPRODUCTIVE' },
  { keyword: 'twitter', category: 'UNPRODUCTIVE' },
  { keyword: 'x.com', category: 'UNPRODUCTIVE' },
  { keyword: '9gag', category: 'UNPRODUCTIVE' },
  { keyword: 'pinterest', category: 'UNPRODUCTIVE' },
  { keyword: 'tumblr', category: 'UNPRODUCTIVE' },
  { keyword: 'snapchat', category: 'UNPRODUCTIVE' },
  { keyword: 'tinder', category: 'UNPRODUCTIVE' },
  { keyword: 'bumble', category: 'UNPRODUCTIVE' },
  { keyword: 'steam', category: 'UNPRODUCTIVE' },
  { keyword: 'epic games', category: 'UNPRODUCTIVE' },
  { keyword: 'epicgameslauncher', category: 'UNPRODUCTIVE' },
  { keyword: 'battle.net', category: 'UNPRODUCTIVE' },
  { keyword: 'riot client', category: 'UNPRODUCTIVE' },
  { keyword: 'league of legends', category: 'UNPRODUCTIVE' },
  { keyword: 'valorant', category: 'UNPRODUCTIVE' },
  { keyword: 'counter-strike', category: 'UNPRODUCTIVE' },
  { keyword: 'cs2', category: 'UNPRODUCTIVE' },
  { keyword: 'csgo', category: 'UNPRODUCTIVE' },
  { keyword: 'minecraft', category: 'UNPRODUCTIVE' },
  { keyword: 'roblox', category: 'UNPRODUCTIVE' },
  { keyword: 'ea app', category: 'UNPRODUCTIVE' },
  { keyword: 'origin.exe', category: 'UNPRODUCTIVE' },
  { keyword: 'ubisoft connect', category: 'UNPRODUCTIVE' },
  { keyword: 'gog galaxy', category: 'UNPRODUCTIVE' },
  { keyword: 'genshin impact', category: 'UNPRODUCTIVE' },
  { keyword: 'fortnite', category: 'UNPRODUCTIVE' },
  { keyword: 'dota 2', category: 'UNPRODUCTIVE' },
  { keyword: 'torrent', category: 'UNPRODUCTIVE' },
  { keyword: 'bittorrent', category: 'UNPRODUCTIVE' },
  { keyword: 'qbittorrent', category: 'UNPRODUCTIVE' },
  { keyword: 'utorrent', category: 'UNPRODUCTIVE' },
  { keyword: 'stremio', category: 'UNPRODUCTIVE' },
  { keyword: 'popcorn time', category: 'UNPRODUCTIVE' },

  // --- System Utilities & Neutral ---
  { keyword: 'explorer', category: 'NEUTRAL' },
  { keyword: 'file explorer', category: 'NEUTRAL' },
  { keyword: 'finder', category: 'NEUTRAL' },
  { keyword: 'system settings', category: 'NEUTRAL' },
  { keyword: 'systemsettings', category: 'NEUTRAL' },
  { keyword: 'settings', category: 'NEUTRAL' },
  { keyword: 'task manager', category: 'NEUTRAL' },
  { keyword: 'taskmgr', category: 'NEUTRAL' },
  { keyword: 'calculator', category: 'NEUTRAL' },
  { keyword: 'calc.exe', category: 'NEUTRAL' },
  { keyword: 'control panel', category: 'NEUTRAL' },
  { keyword: '1password', category: 'NEUTRAL' },
  { keyword: 'bitwarden', category: 'NEUTRAL' },
  { keyword: 'keepass', category: 'NEUTRAL' },
  { keyword: 'lastpass', category: 'NEUTRAL' },
  { keyword: 'notepad', category: 'NEUTRAL' },
];

/**
 * Evaluates an app name and optional window title against the Smart Dictionary.
 * Returns 'PRODUCTIVE', 'UNPRODUCTIVE', 'NEUTRAL', or null if unclassified.
 */
export function getSmartCategory(
  appName: string,
  windowTitle: string = ''
): 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL' | null {
  if (!appName && !windowTitle) return null;

  const text = `${appName || ''} ${windowTitle || ''}`.toLowerCase();

  // Search exact or substring match in dictionary
  for (const entry of SMART_PRODUCTIVITY_DICTIONARY) {
    if (text.includes(entry.keyword.toLowerCase())) {
      return entry.category;
    }
  }

  return null;
}

/**
 * Resolves category with full fallback chain:
 * 1. Team-specific custom rule (highest priority)
 * 2. Company-wide custom rule
 * 3. Smart Autonomous Dictionary (100+ standard apps)
 * 4. Productive by Default fallback (Active work software during tracked hours is assumed productive)
 */
export function resolveAutonomousCategory(
  appName: string,
  windowTitle: string = '',
  teamId: string | null = null,
  rules: Array<{ teamId: string | null; appName: string; pattern?: string | null; category: string }> = []
): 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL' {
  const text = `${appName || ''} ${windowTitle || ''}`.toLowerCase();

  // 1. Team-specific rule
  if (teamId) {
    const teamRule = rules.find(
      (r) =>
        r.teamId === teamId &&
        ((r.pattern && text.includes(r.pattern.toLowerCase())) ||
          (r.appName && text.includes(r.appName.toLowerCase())))
    );
    if (teamRule) return teamRule.category as any;
  }

  // 2. Global custom rule
  const globalRule = rules.find(
    (r) =>
      !r.teamId &&
      ((r.pattern && text.includes(r.pattern.toLowerCase())) ||
        (r.appName && text.includes(r.appName.toLowerCase())))
  );
  if (globalRule) return globalRule.category as any;

  // 3. Smart Dictionary
  const dictCategory = getSmartCategory(appName, windowTitle);
  if (dictCategory) return dictCategory;

  // 4. Default to PRODUCTIVE for active work sessions instead of penalizing employees
  return 'PRODUCTIVE';
}
