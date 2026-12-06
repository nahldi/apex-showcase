                                                                                 
  
                                                                             
                                                                          
                                                                  
                                                                              



  
                                                                                
                                               
  
                                                                               
                                                                           
import type { Options as ReactMarkdownOptions } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

type MdPluginList = NonNullable<ReactMarkdownOptions['remarkPlugins']>;

                                                     
export const CHAT_REMARK_PLUGINS: MdPluginList = [
  remarkGfm,
  [remarkMath, { singleDollarTextMath: false }],
];

                                                                             
export const CHAT_REHYPE_PLUGINS: NonNullable<ReactMarkdownOptions['rehypePlugins']> = [rehypeKatex];
