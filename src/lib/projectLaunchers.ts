import type { LucideIcon } from 'lucide-react';
import { ShieldCheck, ChartCandlestick, Box } from 'lucide-react';

                                                                             
                                                                                
                                                                            
export interface BuiltinLauncher {
  id: 'elxr' | 'vantage';
  label: string;
  icon: LucideIcon;
  desc: string;
}

export const BUILTIN_LAUNCHERS: BuiltinLauncher[] = [
  { id: 'elxr', label: 'ELXR', icon: ShieldCheck, desc: 'Operator dashboard' },
  { id: 'vantage', label: 'VANTAGE', icon: ChartCandlestick, desc: 'Paper trading' },
];

                                                                                   
                                                                                     
                                                                                  
                                                                                   
                                                                             
                                                                              
export interface BuiltinActionLauncher {
  id: 'roblox-studio';
  label: string;
  icon: LucideIcon;
  desc: string;
  action: 'embed-roblox-studio';
  windowsOnly?: boolean;
}

export const BUILTIN_ACTION_LAUNCHERS: BuiltinActionLauncher[] = [
                                                                                      
                                                                                   
                                          
                                                                                   
  { id: 'roblox-studio', label: 'Roblox Studio', icon: Box, desc: 'Embed Studio + build via MCP', action: 'embed-roblox-studio', windowsOnly: true },
];
