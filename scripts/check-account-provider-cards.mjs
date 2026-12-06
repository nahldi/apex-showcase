                                                                               
                                                                            
                                                                            
                                                                         
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const settings = read('src/components/SettingsPage.tsx');
const pkg = JSON.parse(read('package.json'));
const failures = [];
const need = (condition, message) => {
  if (!condition) failures.push(message);
};

                
need(
  pkg.scripts?.['check:account-provider-cards'] === 'node scripts/check-account-provider-cards.mjs',
  'package: check:account-provider-cards is registered',
);

                                                                                   
const accountStart = settings.indexOf('function AccountTab()');
const accountEnd = settings.indexOf('function PrivacyTab()');
need(accountStart >= 0 && accountEnd > accountStart, 'AccountTab exists before PrivacyTab');
const account = accountStart >= 0 && accountEnd > accountStart ? settings.slice(accountStart, accountEnd) : '';
const devStart = settings.indexOf('function DesktopDeveloperTab()');
need(devStart >= 0, 'DesktopDeveloperTab still exists');
const developer = devStart >= 0 ? settings.slice(devStart) : '';

                                                                         
need(/ProviderCard/.test(account), 'AccountTab renders ProviderCard');
need(/id:\s*'claude'/.test(account), 'card: claude provider descriptor present');
need(/id:\s*'openai'/.test(account) && /name:\s*'ChatGPT'/.test(account), 'card: openai/ChatGPT provider descriptor present');
need(/id:\s*'xai'/.test(account) && /name:\s*'Grok'/.test(account), 'card: xai/Grok provider descriptor present');
need(/id:\s*'moonshot'/.test(account) && /name:\s*'Kimi'/.test(account), 'card: moonshot/Kimi provider descriptor present');
need(/methods:\s*\{/.test(account) && /subscription:\s*\{/.test(account) && /apiKey:\s*\{/.test(account),
  'cards are capability-driven: methods { subscription / apiKey } descriptor shape');

                                                                             
                                                          
need(!/if\s*\(!auth\.signedIn\)\s*\{\s*return/.test(account), 'no early-return hiding the tab when Claude is signed out');

                                                       
need(/aria-expanded=\{expanded\}/.test(settings), 'ProviderCard toggle carries aria-expanded');
need(/aria-controls=\{panelId\}/.test(settings), 'ProviderCard toggle carries aria-controls');
need(/acct-card-body/.test(settings), 'expanded panel uses the acct-card-body reveal class');
const css = read('src/index.css');
need(/acct-card-expand/.test(css) && /prefers-reduced-motion:\s*reduce[\s\S]{0,200}?\.acct-card-body\s*\{\s*animation:\s*none/.test(css),
  'index.css: acct-card-expand keyframes exist and are disabled under prefers-reduced-motion');

                                 
                                                                                      
const claudeCardStart = account.indexOf("      id: 'claude'");
const claudeCardEnd = account.indexOf("      id: 'openai'", claudeCardStart);
const claudeCard = claudeCardStart >= 0 && claudeCardEnd > claudeCardStart
  ? account.slice(claudeCardStart, claudeCardEnd)
  : '';
                                                                          
                                                                     
const claudeMethodContract = (card) => (
  /tagline:\s*'Anthropic · subscription or Console API key'/.test(card)
  && /apiKey:\s*\{\s*label:\s*'API key',\s*pane:\s*claudeApiKeyPane/.test(card)
  && /subscription:\s*\{\s*label:\s*'Subscription',\s*pane:\s*claudeSavedIdentitiesPane/.test(card)
  && /Sign in with Claude/.test(card)
);
need(claudeMethodContract(claudeCard),
  'claude: subscription sign-in and API-key panes must both be offered');
const claudeSubscriptionMutant = claudeCard.replace(
  "subscription: { label: 'Subscription', pane: claudeSavedIdentitiesPane },",
  '',
);
need(claudeSubscriptionMutant !== claudeCard && !claudeMethodContract(claudeSubscriptionMutant),
  'mutation tooth: dropping the Claude subscription pane must break the guard');
need(/acct\.addAccount\('claude'\)/.test(account) && /acct\.switchTo\('claude',\s*a\.id\)/.test(account),
  'claude: subscription accounts expose add and switch actions');
need(/acct\.removeAccount\('claude',\s*a\.id\)/.test(account), 'claude: removeAccount wired');
need(/PlanBadge/.test(account) && /accountLabel\(/.test(account), 'claude: reuses PlanBadge + accountLabel');
                                                                                       
need(/acct\.addAccount\('openai'\)/.test(account), 'openai: addAccount (subscription sign-in) wired');
need(/acct\.switchTo\('openai',\s*a\.id\)/.test(account), 'openai: switchTo wired');
need(/acct\.removeAccount\('openai',\s*a\.id\)/.test(account), 'openai: removeAccount wired');
need(/openaiAccountsError/.test(account), 'openai: accounts error surface preserved');
                                                            
need(/window\.api\.claude\s*[\n\s]*\.xaiStatus\(\)|window\.api\.claude\.xaiStatus\(\)/.test(account), 'xai: xaiStatus() wired for real status');
need(/window\.api\.grok\.signIn\(\)/.test(account), 'xai: real Grok device-OAuth signIn wired');
need(/window\.api\.grok\.cancelSignIn\(\)/.test(account), 'xai: Grok waiting device flow can be cancelled');
                                                                              
need(/window\.api\.settings\.set\(\{\s*moonshotApiKey/.test(account), 'kimi: moonshot API-key save wired in the Account card');
need(/moonshotApiKeySet/.test(account), 'kimi: moonshot key-set status surfaced');
need(/window\.api\.kimi\.signIn\(\)/.test(account), 'kimi: real device OAuth signIn wired');
need(/window\.api\.kimi\.cancelSignIn\(\)/.test(account), 'kimi: waiting device flow can be cancelled');
need(/window\.api\.kimi\.onProgress/.test(account), 'kimi: live OAuth progress is consumed');
need(/window\.api\.claude\.kimiStatus\(\)/.test(account) && /setKimiStatus\(s \?\? emptyKimiStatus\)/.test(account),
  'kimi: signed-in state comes only from the real main-process status');
                                                
need(/const nextKey = apiKey\.trim\(\);[\s\S]*?window\.api\.settings\.set\(\{\s*apiKey:\s*nextKey\s*\}\)/.test(account),
  'claude: anthropic API-key save wired in the Account card');
need(/setApiKeySet\(!!nextKey\)/.test(account) && /setApiKey\(''\)/.test(account),
  'claude: key presence updates and the secret input clears after save');
need(/sk-ant-/.test(account), 'claude: anthropic API-key input present in the Account card');

                                                              
need(!/moonshotApiKey/.test(developer), 'developer tab: moonshot API-key section removed');
need(!/sk-ant-/.test(developer) && !/apiKey\.trim\(\)/.test(developer), 'developer tab: anthropic API-key section removed');
need(/Section title="Debug"/.test(developer), 'developer tab: Debug section kept intact');

if (failures.length) {
  console.error('check:account-provider-cards FAILED');
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
console.log('check:account-provider-cards OK');
