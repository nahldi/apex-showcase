import { useCallback, useEffect, useRef } from 'react';
import { useSessions } from '../../stores/sessions';
import type { CollabSignalEnvelope } from '../../types';
import { makeSnapshot } from '../../lib/collab/protocol';

type Peer = {
  shareId: string;
  peerId: string;
  sessionId: string;
  pc: RTCPeerConnection;
  channel?: RTCDataChannel;
};

                                                                               
                                                                              
                                                                                  
                                                                           
                                    
const CHANNEL_BUFFER_LIMIT = 1_000_000;       
                                                                            
                                                                                 
const FLUSH_INTERVAL_MS = 200;

export function CollabHostBridge() {
  const sessions = useSessions((s) => s.sessions);
  const peersRef = useRef(new Map<string, Peer>());
                                                                                
                                                    
  const lastSentRef = useRef(new Map<string, string>());
  const flushTimerRef = useRef<number | null>(null);

                                                                                
  const sendToPeer = useCallback((peer: Peer) => {
    const ch = peer.channel;
    if (ch?.readyState !== 'open') return;
    const session = useSessions.getState().sessions.find((s) => s.id === peer.sessionId);
    if (!session) return;
                                                                                    
    if (ch.bufferedAmount > CHANNEL_BUFFER_LIMIT) return;
    const key = `${peer.shareId}:${peer.peerId}`;
    const payload = JSON.stringify(makeSnapshot(session));
    if (lastSentRef.current.get(key) === payload) return;                   
    try {
      ch.send(payload);
      lastSentRef.current.set(key, payload);
    } catch {
                                                                                   
    }
  }, []);

  const broadcast = useCallback(() => {
    for (const peer of peersRef.current.values()) sendToPeer(peer);
  }, [sendToPeer]);

                                                                           
  const scheduleBroadcast = useCallback(() => {
    if (flushTimerRef.current != null) return;
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      broadcast();
    }, FLUSH_INTERVAL_MS);
  }, [broadcast]);

  const dropPeer = useCallback((key: string) => {
    peersRef.current.get(key)?.pc.close();
    peersRef.current.delete(key);
    lastSentRef.current.delete(key);
  }, []);

  useEffect(() => {
    async function openPeerConnection(signal: CollabSignalEnvelope) {
      const status = await window.api.collab.status();
      const share = status.shares.find((s) => s.shareId === signal.shareId);
      if (!share) return;
      const key = `${signal.shareId}:${signal.peerId}`;
                                                                                 
                                                                             
      dropPeer(key);
      const pc = new RTCPeerConnection({ iceServers: [] });
      const peer: Peer = { shareId: signal.shareId, peerId: signal.peerId, sessionId: share.sessionId, pc };
      peersRef.current.set(key, peer);
      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          window.api.collab.sendSignal({ shareId: signal.shareId, peerId: signal.peerId, type: 'candidate', payload: ev.candidate.toJSON() });
        }
      };
      pc.ondatachannel = (ev) => {
        peer.channel = ev.channel;
        peer.channel.onopen = () => sendToPeer(peer);
        peer.channel.onmessage = () => {
                                                                                   
        };
      };
      try {
        await pc.setRemoteDescription(signal.payload as RTCSessionDescriptionInit);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await window.api.collab.sendSignal({ shareId: signal.shareId, peerId: signal.peerId, type: 'answer', payload: answer });
      } catch (err) {
                                                                                 
                                                                             
        console.warn('[collab] peer negotiation failed; dropping', err);
        dropPeer(key);
      }
    }

    const offSignal = window.api.collab.onSignal(async (signal) => {
      const key = `${signal.shareId}:${signal.peerId}`;
      if (signal.type === 'offer') {
        await openPeerConnection(signal);
        return;
      }
      const peer = peersRef.current.get(key);
      if (!peer) return;
      if (signal.type === 'candidate' && signal.payload) {
        await peer.pc.addIceCandidate(signal.payload as RTCIceCandidateInit).catch(() => {});
      }
      if (signal.type === 'leave') {
        dropPeer(key);
      }
    });
    const offPeer = window.api.collab.onPeerStatus((info) => {
      if (!info.connected) {
        dropPeer(`${info.shareId}:${info.peerId}`);
      }
    });
    return () => {
      offSignal();
      offPeer();
      if (flushTimerRef.current != null) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      for (const peer of peersRef.current.values()) peer.pc.close();
      peersRef.current.clear();
      lastSentRef.current.clear();
    };
  }, [sendToPeer, dropPeer]);

                                                                                
                                                         
  useEffect(() => {
    scheduleBroadcast();
  }, [sessions, scheduleBroadcast]);

  return null;
}
