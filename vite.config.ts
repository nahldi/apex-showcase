import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import renderer from 'vite-plugin-electron-renderer';
import path from 'node:path';

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    electron([
      {
        entry: 'electron/main.ts',
        vite: {
          build: {
            outDir: 'dist-electron',
                                                                               
                                                                            
                                                                         
                                                                             
                                                                                
                                                                                  
            emptyOutDir: command === 'build',
            rollupOptions: {
                                                                                
                                                                          
                                                                                 
                                                                         
              external: [
                'electron',
                '@homebridge/node-pty-prebuilt-multiarch',
                'node-pty',
                /^node:/,
              ],
              output: { format: 'es', entryFileNames: 'main.js' },
            },
          },
        },
      },
      {
        entry: 'electron/preload.ts',
        onstart(options) {
          options.reload();
        },
        vite: {
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              external: ['electron'],
              output: { format: 'es', entryFileNames: 'preload.mjs' },
            },
          },
        },
      },
      {
                                                                            
                                                                                    
                                                                                
                                                                           
        entry: 'electron/browserStealthPreload.cjs',
        vite: {
          build: {
            outDir: 'dist-electron',
                                                                                
                                                                              
                                                                                
                                                                                  
                                                                            
                                                                          
                                                                            
            lib: false,
            rollupOptions: {
              input: 'electron/browserStealthPreload.cjs',
              external: ['electron'],
              output: { format: 'cjs', entryFileNames: 'browserStealthPreload.cjs' },
            },
          },
        },
      },
      {
                                                                                   
                                                                                    
                                                                           
                                                                                    
                                                
        entry: 'electron/extensionPopupPreload.cjs',
        vite: {
          build: {
            outDir: 'dist-electron',
            lib: false,
            rollupOptions: {
              input: 'electron/extensionPopupPreload.cjs',
              external: ['electron'],
              output: { format: 'cjs', entryFileNames: 'extensionPopupPreload.cjs' },
            },
          },
        },
      },
      {
                                                                                       
                                                                                      
                                                                                          
                                                                                        
        entry: 'electron/streamWorker.ts',
        vite: {
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              external: ['electron', /^node:/],
              output: { format: 'es', entryFileNames: 'streamWorker.mjs' },
            },
          },
        },
      },
      {
                                                                                  
                                                                                     
        entry: 'electron/sessionPersistenceWorker.ts',
        vite: {
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              external: ['electron', /^node:/],
              output: { format: 'es', entryFileNames: 'sessionPersistenceWorker.mjs' },
            },
          },
        },
      },
      {
                                                                               
                                                            
        entry: 'electron/updateStagingWorker.ts',
        vite: {
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              external: ['electron', /^node:/],
              output: { format: 'es', entryFileNames: 'updateStagingWorker.mjs' },
            },
          },
        },
      },
      {
                                                                             
                                                                              
        entry: 'electron/codexHomeRetentionWorker.ts',
        vite: {
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              external: ['electron', /^node:/],
              output: { format: 'es', entryFileNames: 'codexHomeRetentionWorker.mjs' },
            },
          },
        },
      },
    ]),
    renderer(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
                                                                              
                                                                               
                                                                           
                                                                  
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (!id.includes('node_modules')) return undefined;
                                                                            
                                                                              
                                                   
                                                                            
                                                                             
                                                                             
                                               
          if (id.includes('refractor') || id.includes('prismjs')) {
            return undefined;
          }
                                                                              
                                                                                  
                                                                                  
                                                                                     
                                                                                
                                                                                 
                                                                     
          if (id.includes('@monaco-editor') || id.includes('monaco-editor')) {
            return undefined;
          }
          if (id.includes('@xterm') || id.includes('xterm')) {
            return 'vendor-xterm';
          }
                                                                                 
                                                                                 
                                                                                    
                                                                              
                                                                                  
                                                                                 
                                                                            
                                                                                     
                                                                                 
                                                                                
          if (id.includes('react-dom') || id.includes('scheduler') || /\/react\//.test(id) || /[\\/]react[\\/]/.test(id)) {
            return 'vendor-react';
          }
          if (id.includes('lucide-react')) {
            return 'vendor-icons';
          }
          return 'vendor-misc';
        },
      },
    },
  },
  server: {
    port: 5173,
  },
}));
