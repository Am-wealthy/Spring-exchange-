import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Send,
  MapPin,
  MessageCircle,
  Loader2,
  FileText,
  ShieldCheck,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Wallet,
  ExternalLink,
  Ban,
} from 'lucide-react';
import { Listing, StudentProfile } from '../types';
import { formatNaira } from '../utils/marketplace';
import { getSupabaseAccessToken, isUuid, supabase } from '../lib/supabase';
import { getFirebaseIdToken } from '../lib/firebase';
import {
  appendUniqueChatMessage,
  buildSkillChatRoomId,
  calculateSkillEscrowSplit,
  isSkillProviderForListing,
  resolveListingRecipientKey,
  resolveUserChatKey,
  sanitizeChatText,
  validateSkillOfferInput,
  type SkillBookingOffer,
  type SkillChatMessage,
  type SkillOfferStatus,
} from '../utils/skillChat';
import { OptimizedImage } from './OptimizedImage';

interface SkillChatModalProps {
  listing: Listing | null;
  profile: StudentProfile;
  onClose: () => void;
  onBookSkill?: (listing: Listing) => void;
  onOfferPaid?: (payload: {
    offerId: string;
    orderId?: string | null;
    orderNumber?: string | null;
    amountPaid: number;
    newBalance?: number;
    listing: Listing;
    offer: SkillBookingOffer;
  }) => void;
  onOpenWallet?: () => void;
  onOpenOrders?: () => void;
}

interface SupabaseSkillChatThread {
  id: string;
  skill_id: string;
  buyer_id: string;
  provider_id: string;
  updated_at: string;
  buyerName?: string;
}

interface SupabaseSkillOfferRow {
  id: string;
  chat_id: string;
  skill_id: string;
  buyer_id: string;
  provider_id: string;
  agreed_price: number | string;
  scheduled_date: string;
  description: string;
  status: SkillOfferStatus;
  order_id: string | null;
  booking_id: string | null;
  paid_at: string | null;
  created_at: string;
}

interface SupabaseSkillMessageRow {
  id: string;
  chat_id: string;
  sender_id: string;
  buyer_id: string;
  provider_id: string;
  message_type: 'text' | 'offer';
  content: string;
  offer_id: string | null;
  created_at: string;
}

const QUICK_PROMPTS = [
  'Hi! Are you available for this service today?',
  'Where at Wordspring or nearby can we meet?',
  'Can you send a Booking Offer with your agreed price?',
];

function getDefaultScheduledDateTimeLocal(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function mapSupabaseOfferRow(row: SupabaseSkillOfferRow): SkillBookingOffer {
  return {
    id: row.id,
    chatId: row.chat_id,
    skillId: row.skill_id,
    buyerId: row.buyer_id,
    providerId: row.provider_id,
    agreedPrice: Number(row.agreed_price),
    scheduledDate: row.scheduled_date,
    description: row.description,
    status: row.status,
    orderId: row.order_id,
    bookingId: row.booking_id,
    paidAt: row.paid_at,
    createdAt: row.created_at,
  };
}

function isMissingRelationError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

export const SkillChatModal: React.FC<SkillChatModalProps> = ({
  listing,
  profile,
  onClose,
  onOfferPaid,
  onOpenWallet,
  onOpenOrders,
}) => {
  const [messages, setMessages] = useState<SkillChatMessage[]>([]);
  const [offersById, setOffersById] = useState<Record<string, SkillBookingOffer>>({});
  const [draft, setDraft] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  // Supabase private chat mode state
  const [chatBackend, setChatBackend] = useState<'supabase' | 'hybrid'>('hybrid');
  const [supabaseThreads, setSupabaseThreads] = useState<SupabaseSkillChatThread[]>([]);
  const [activeChatThread, setActiveChatThread] = useState<SupabaseSkillChatThread | null>(null);
  const [hybridThreads, setHybridThreads] = useState<
    Array<{ roomId: string; otherParticipantKey: string; otherParticipantName: string }>
  >([]);
  const [selectedHybridRoomId, setSelectedHybridRoomId] = useState<string>('');

  // Provider Booking Offer Card composer state
  const [showOfferForm, setShowOfferForm] = useState(false);
  const [offerPrice, setOfferPrice] = useState('');
  const [offerDate, setOfferDate] = useState(getDefaultScheduledDateTimeLocal);
  const [offerDesc, setOfferDesc] = useState('');
  const [offerValidationError, setOfferValidationError] = useState<string | null>(null);
  const [isSendingOffer, setIsSendingOffer] = useState(false);

  // Offer payment / action state
  const [payingOfferId, setPayingOfferId] = useState<string | null>(null);
  const [updatingOfferId, setUpdatingOfferId] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isProvider = useMemo(
    () => isSkillProviderForListing(listing, profile),
    [listing, profile]
  );

  const currentUserKey = useMemo(() => resolveUserChatKey(profile), [profile]);
  const recipientKey = useMemo(
    () => (listing ? resolveListingRecipientKey(listing) : ''),
    [listing]
  );

  const defaultHybridRoomId = useMemo(() => {
    if (!listing || !currentUserKey || !recipientKey) return '';
    return buildSkillChatRoomId(listing.id, currentUserKey, recipientKey);
  }, [listing, currentUserKey, recipientKey]);

  const activeHybridRoomId = useMemo(() => {
    if (isProvider && selectedHybridRoomId) return selectedHybridRoomId;
    return defaultHybridRoomId;
  }, [isProvider, selectedHybridRoomId, defaultHybridRoomId]);

  const canAttemptSupabase = useMemo(() => {
    if (!listing || !profile.isGoogleSignedIn) return false;
    return (
      isUuid(profile.id) &&
      isUuid(listing.dbUuid || listing.id) &&
      isUuid(listing.sellerId)
    );
  }, [listing, profile]);

  // Reset form defaults when opening a new listing
  useEffect(() => {
    if (!listing) return;
    setOfferPrice(String(Math.max(100, listing.price || 1000)));
    setOfferDate(getDefaultScheduledDateTimeLocal());
    setOfferDesc('');
    setOfferValidationError(null);
    setShowOfferForm(false);
    setErrorText(null);
    setInfoBanner(null);
    setSelectedHybridRoomId('');
    setActiveChatThread(null);
    setSupabaseThreads([]);
    setHybridThreads([]);
    setOffersById({});
  }, [listing]);

  const mapSupabaseMessagesToUi = useCallback(
    (
      rows: SupabaseSkillMessageRow[],
      offersMap: Record<string, SkillBookingOffer>,
      thread: SupabaseSkillChatThread,
      activeListing: Listing
    ): SkillChatMessage[] => {
      return rows.map((row) => {
        const senderIsProvider = row.sender_id === thread.provider_id;
        return {
          id: row.id,
          roomId: thread.id,
          listingId: activeListing.id,
          listingTitle: activeListing.title,
          senderKey: row.sender_id,
          senderName: senderIsProvider
            ? activeListing.sellerName
            : thread.buyerName || (row.sender_id === profile.id ? profile.name : 'Market Buyer'),
          recipientKey: senderIsProvider ? thread.buyer_id : thread.provider_id,
          recipientName: senderIsProvider
            ? thread.buyerName || 'Market Buyer'
            : activeListing.sellerName,
          messageType: row.message_type,
          offerId: row.offer_id || undefined,
          offer: row.offer_id ? offersMap[row.offer_id] : undefined,
          text: row.content,
          createdAt: row.created_at,
        };
      });
    },
    [profile.id, profile.name]
  );

  const loadSupabaseThreadMessages = useCallback(
    async (thread: SupabaseSkillChatThread, activeListing: Listing) => {
      const [msgsRes, offersRes] = await Promise.all([
        supabase
          .from('skill_messages')
          .select('id, chat_id, sender_id, buyer_id, provider_id, message_type, content, offer_id, created_at')
          .eq('chat_id', thread.id)
          .order('created_at', { ascending: true }),
        supabase
          .from('skill_offers')
          .select('id, chat_id, skill_id, buyer_id, provider_id, agreed_price, scheduled_date, description, status, order_id, booking_id, paid_at, created_at')
          .eq('chat_id', thread.id)
          .order('created_at', { ascending: true }),
      ]);

      const nextOffers: Record<string, SkillBookingOffer> = {};
      ((offersRes.data || []) as SupabaseSkillOfferRow[]).forEach((o) => {
        const mapped = mapSupabaseOfferRow(o);
        nextOffers[mapped.id] = mapped;
      });
      setOffersById(nextOffers);

      const mappedMsgs = mapSupabaseMessagesToUi(
        (msgsRes.data || []) as SupabaseSkillMessageRow[],
        nextOffers,
        thread,
        activeListing
      );
      setMessages(mappedMsgs);
    },
    [mapSupabaseMessagesToUi]
  );

  // Initialize chat backend (Supabase skill_chats when available, else /api/chat/*)
  useEffect(() => {
    if (!listing) return;
    let active = true;

    const init = async () => {
      setIsLoading(true);
      setMessages([]);
      setErrorText(null);

      if (canAttemptSupabase && profile.id) {
        const { data: sessionData } = await supabase.auth.getSession();
        const uid = sessionData.session?.user?.id;
        const skillUuid = listing.dbUuid || listing.id;
        const providerUuid = listing.sellerId!;

        if (uid && uid === profile.id) {
          if (isProvider) {
            const { data: threads, error: threadsErr } = await supabase
              .from('skill_chats')
              .select('id, skill_id, buyer_id, provider_id, updated_at')
              .eq('skill_id', skillUuid)
              .eq('provider_id', uid)
              .order('updated_at', { ascending: false });

            if (!active) return;

            if (!threadsErr) {
              setChatBackend('supabase');
              const rows = (threads || []) as SupabaseSkillChatThread[];
              if (rows.length > 0) {
                const buyerIds = Array.from(new Set(rows.map((r) => r.buyer_id)));
                const { data: buyerProfiles } = await supabase
                  .from('public_profiles')
                  .select('id, full_name')
                  .in('id', buyerIds);
                const nameMap = new Map<string, string>(
                  ((buyerProfiles || []) as Array<{ id: string; full_name: string }>).map((b) => [
                    b.id,
                    b.full_name,
                  ])
                );
                const hydrated = rows.map((r) => ({
                  ...r,
                  buyerName: nameMap.get(r.buyer_id) || 'Market Buyer',
                }));
                if (!active) return;
                setSupabaseThreads(hydrated);
                setActiveChatThread(hydrated[0]);
                await loadSupabaseThreadMessages(hydrated[0], listing);
              } else {
                setSupabaseThreads([]);
                setActiveChatThread(null);
              }
              setIsLoading(false);
              return;
            }
            if (!isMissingRelationError(threadsErr)) {
              setErrorText(threadsErr.message);
            }
          } else {
            // Buyer side: find or create private 1-on-1 chat row
            let { data: existingChat, error: selectErr } = await supabase
              .from('skill_chats')
              .select('id, skill_id, buyer_id, provider_id, updated_at')
              .eq('skill_id', skillUuid)
              .eq('buyer_id', uid)
              .eq('provider_id', providerUuid)
              .maybeSingle();

            if (!active) return;

            if (!selectErr && !existingChat) {
              const insertRes = await supabase
                .from('skill_chats')
                .insert({
                  skill_id: skillUuid,
                  buyer_id: uid,
                  provider_id: providerUuid,
                })
                .select('id, skill_id, buyer_id, provider_id, updated_at')
                .single();
              existingChat = insertRes.data;
              selectErr = insertRes.error;
            }

            if (!active) return;

            if (!selectErr && existingChat) {
              setChatBackend('supabase');
              const thread: SupabaseSkillChatThread = {
                ...(existingChat as SupabaseSkillChatThread),
                buyerName: profile.name,
              };
              setSupabaseThreads([thread]);
              setActiveChatThread(thread);
              await loadSupabaseThreadMessages(thread, listing);
              setIsLoading(false);
              return;
            }
            if (selectErr && !isMissingRelationError(selectErr)) {
              setErrorText(selectErr.message);
            }
          }
        }
      }

      if (!active) return;
      setChatBackend('hybrid');

      // Provider in hybrid mode: load incoming threads for this listing
      if (isProvider && currentUserKey) {
        try {
          const authToken = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
          if (authToken) {
            const threadsRes = await fetch('/api/chat/threads', {
              headers: { Authorization: `Bearer ${authToken}` },
            });
            const threadsData = await threadsRes.json().catch(() => null);
            if (active && threadsRes.ok && Array.isArray(threadsData?.threads)) {
              const matching = (threadsData.threads as Array<any>).filter(
                (t) => t.listingId === listing.id
              );
              setHybridThreads(matching);
              if (matching.length > 0) {
                setSelectedHybridRoomId(matching[0].roomId);
              }
            }
          }
        } catch {
          // Ignore thread list error
        }
      }

      setIsLoading(false);
    };

    void init();
    return () => {
      active = false;
    };
  }, [
    listing,
    canAttemptSupabase,
    profile.id,
    profile.name,
    isProvider,
    currentUserKey,
    loadSupabaseThreadMessages,
  ]);

  // Supabase Realtime listener for active chat thread
  useEffect(() => {
    if (chatBackend !== 'supabase' || !activeChatThread || !listing) return;

    const channel = supabase
      .channel(`skill-chat:${activeChatThread.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'skill_messages',
          filter: `chat_id=eq.${activeChatThread.id}`,
        },
        (payload) => {
          const row = payload.new as SupabaseSkillMessageRow;
          setMessages((prev) => {
            const mapped = mapSupabaseMessagesToUi(
              [row],
              offersById,
              activeChatThread,
              listing
            )[0];
            return appendUniqueChatMessage(prev, mapped);
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'skill_offers',
          filter: `chat_id=eq.${activeChatThread.id}`,
        },
        (payload) => {
          const row = payload.new as SupabaseSkillOfferRow;
          if (!row?.id) return;
          const mappedOffer = mapSupabaseOfferRow(row);
          setOffersById((prev) => ({ ...prev, [mappedOffer.id]: mappedOffer }));
        }
      )
      .subscribe((status) => {
        setWsConnected(status === 'SUBSCRIBED');
      });

    return () => {
      setWsConnected(false);
      void supabase.removeChannel(channel);
    };
  }, [chatBackend, activeChatThread, listing, mapSupabaseMessagesToUi, offersById]);

  // Hybrid REST + WebSocket listener when in hybrid mode
  useEffect(() => {
    if (chatBackend !== 'hybrid' || !listing || !activeHybridRoomId) return;

    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const loadHistory = async () => {
      try {
        const authToken = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
        if (!authToken) return;
        const res = await fetch(
          `/api/chat/messages?roomId=${encodeURIComponent(activeHybridRoomId)}`,
          { headers: { Authorization: `Bearer ${authToken}` } }
        );
        const data = await res.json().catch(() => null);
        if (!active) return;
        if (res.ok && Array.isArray(data?.messages)) {
          setMessages((prev) => {
            let merged = prev;
            for (const msg of data.messages as SkillChatMessage[]) {
              if (msg.offer) {
                setOffersById((oPrev) => ({ ...oPrev, [msg.offer!.id]: msg.offer! }));
              }
              merged = appendUniqueChatMessage(merged, msg);
            }
            return merged;
          });
        }
      } catch {
        // Non-blocking
      }
    };

    const connectSocket = async () => {
      if (!active || typeof window === 'undefined') return;
      const authToken = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
      if (!authToken || !active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socketUrl = `${protocol}//${window.location.host}/ws/chat?token=${encodeURIComponent(authToken)}`;

      try {
        ws = new WebSocket(socketUrl);
      } catch {
        return;
      }

      ws.onopen = () => {
        if (!active) return;
        setWsConnected(true);
        ws?.send(JSON.stringify({ type: 'chat:join', roomId: activeHybridRoomId }));
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const payload = JSON.parse(String(event.data || '{}'));
          if (payload?.roomId !== activeHybridRoomId) return;

          if (payload.type === 'chat:history' && Array.isArray(payload.messages)) {
            setMessages((prev) => {
              let merged = prev;
              for (const m of payload.messages as SkillChatMessage[]) {
                if (m.offer) {
                  setOffersById((oPrev) => ({ ...oPrev, [m.offer!.id]: m.offer! }));
                }
                merged = appendUniqueChatMessage(merged, m);
              }
              return merged;
            });
          } else if (payload.type === 'chat:message' && payload.message) {
            const incoming = payload.message as SkillChatMessage;
            if (incoming.offer) {
              setOffersById((oPrev) => ({ ...oPrev, [incoming.offer!.id]: incoming.offer! }));
            }
            setMessages((prev) => {
              const withoutSameId = prev.filter((m) => m.id !== incoming.id);
              return appendUniqueChatMessage(withoutSameId, incoming);
            });
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connectSocket, 2500);
      };
    };

    setMessages([]);
    void loadHistory();
    connectSocket();

    return () => {
      active = false;
      setWsConnected(false);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, [chatBackend, listing, activeHybridRoomId]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, showOfferForm]);

  useEffect(() => {
    if (!listing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [listing, onClose]);

  if (!listing) return null;

  const isFreeNow = listing.availability === 'Free Now';
  const activeBuyerTarget = hybridThreads.find((t) => t.roomId === activeHybridRoomId);
  const canProviderSendOffer =
    isProvider &&
    (chatBackend === 'supabase' ? Boolean(activeChatThread) : Boolean(activeBuyerTarget));

  const offerPreviewSplit = calculateSkillEscrowSplit(Number(offerPrice || 0));

  const handleSendMessage = async (rawText: string) => {
    const cleanText = sanitizeChatText(rawText);
    if (!cleanText || isSending) return;

    if (chatBackend === 'supabase' && activeChatThread && profile.id) {
      setDraft('');
      setIsSending(true);
      setErrorText(null);
      try {
        const { data, error } = await supabase
          .from('skill_messages')
          .insert({
            chat_id: activeChatThread.id,
            sender_id: profile.id,
            buyer_id: activeChatThread.buyer_id,
            provider_id: activeChatThread.provider_id,
            message_type: 'text',
            content: cleanText,
          })
          .select('id, chat_id, sender_id, buyer_id, provider_id, message_type, content, offer_id, created_at')
          .single();

        if (error || !data) {
          throw new Error(error?.message || 'Could not send message.');
        }

        const mapped = mapSupabaseMessagesToUi(
          [data as SupabaseSkillMessageRow],
          offersById,
          activeChatThread,
          listing
        )[0];
        setMessages((prev) => appendUniqueChatMessage(prev, mapped));
        inputRef.current?.focus();
      } catch (err: any) {
        setDraft(cleanText);
        setErrorText(err?.message || 'Failed to deliver message. Try again.');
      } finally {
        setIsSending(false);
      }
      return;
    }

    if (!activeHybridRoomId) return;
    const targetRecipientKey =
      isProvider && activeBuyerTarget ? activeBuyerTarget.otherParticipantKey : recipientKey;
    const targetRecipientName =
      isProvider && activeBuyerTarget ? activeBuyerTarget.otherParticipantName : listing.sellerName;

    const clientMessageId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const optimisticMessage: SkillChatMessage = {
      id: `temp-${clientMessageId}`,
      clientMessageId,
      roomId: activeHybridRoomId,
      listingId: listing.id,
      listingTitle: listing.title,
      senderKey: currentUserKey,
      senderName: profile.name || 'Wordspring Member',
      senderAvatarUrl: profile.avatarUrl || undefined,
      recipientKey: targetRecipientKey,
      recipientName: targetRecipientName,
      messageType: 'text',
      text: cleanText,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => appendUniqueChatMessage(prev, optimisticMessage));
    setDraft('');
    setIsSending(true);
    setErrorText(null);

    try {
      const token = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
      const res = await fetch('/api/chat/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          roomId: activeHybridRoomId,
          clientMessageId,
          listingId: listing.id,
          listingTitle: listing.title,
          senderKey: currentUserKey,
          senderName: profile.name || 'Wordspring Member',
          senderAvatarUrl: profile.avatarUrl || undefined,
          recipientKey: targetRecipientKey,
          recipientName: targetRecipientName,
          recipientUuid: isProvider ? undefined : listing.sellerId,
          messageType: 'text',
          text: cleanText,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.message) {
        throw new Error(data?.error || 'Could not send message.');
      }
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.id !== optimisticMessage.id);
        return appendUniqueChatMessage(withoutTemp, data.message as SkillChatMessage);
      });
      inputRef.current?.focus();
    } catch (err: any) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticMessage.id));
      setDraft(cleanText);
      setErrorText(err?.message || 'Failed to deliver message. Try again.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSendBookingOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isProvider || isSendingOffer) return;

    const validation = validateSkillOfferInput({
      agreedPrice: offerPrice,
      scheduledDate: offerDate,
      description: offerDesc,
    });
    if (!validation.valid) {
      setOfferValidationError(
        validation.errors.agreedPrice ||
          validation.errors.scheduledDate ||
          validation.errors.description ||
          'Check your booking offer fields.'
      );
      return;
    }

    setOfferValidationError(null);
    setIsSendingOffer(true);
    setErrorText(null);

    try {
      if (chatBackend === 'supabase' && activeChatThread && profile.id) {
        const { data: insertedOffer, error: offerErr } = await supabase
          .from('skill_offers')
          .insert({
            chat_id: activeChatThread.id,
            skill_id: activeChatThread.skill_id,
            buyer_id: activeChatThread.buyer_id,
            provider_id: profile.id,
            agreed_price: validation.agreedPriceNaira,
            scheduled_date: validation.scheduledIso,
            description: validation.cleanDescription,
            status: 'pending',
          })
          .select('id, chat_id, skill_id, buyer_id, provider_id, agreed_price, scheduled_date, description, status, order_id, booking_id, paid_at, created_at')
          .single();

        if (offerErr || !insertedOffer) {
          throw new Error(offerErr?.message || 'Could not create booking offer.');
        }

        const mappedOffer = mapSupabaseOfferRow(insertedOffer as SupabaseSkillOfferRow);
        setOffersById((prev) => ({ ...prev, [mappedOffer.id]: mappedOffer }));

        const summaryText = `Booking Offer: ${formatNaira(mappedOffer.agreedPrice)} • ${validation.cleanDescription}`;
        const { data: insertedMsg, error: msgErr } = await supabase
          .from('skill_messages')
          .insert({
            chat_id: activeChatThread.id,
            sender_id: profile.id,
            buyer_id: activeChatThread.buyer_id,
            provider_id: activeChatThread.provider_id,
            message_type: 'offer',
            offer_id: mappedOffer.id,
            content: summaryText,
          })
          .select('id, chat_id, sender_id, buyer_id, provider_id, message_type, content, offer_id, created_at')
          .single();

        if (msgErr || !insertedMsg) {
          throw new Error(msgErr?.message || 'Offer created, but chat notification failed.');
        }

        const uiMsg = mapSupabaseMessagesToUi(
          [insertedMsg as SupabaseSkillMessageRow],
          { ...offersById, [mappedOffer.id]: mappedOffer },
          activeChatThread,
          listing
        )[0];
        setMessages((prev) => appendUniqueChatMessage(prev, uiMsg));
        setShowOfferForm(false);
        setOfferDesc('');
        return;
      }

      if (!activeBuyerTarget) {
        throw new Error('Wait for a buyer to message you before sending an offer.');
      }

      const offerId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `offer-${Date.now()}`;

      const offerObj: SkillBookingOffer = {
        id: offerId,
        chatId: activeHybridRoomId,
        skillId: listing.id,
        buyerId: activeBuyerTarget.otherParticipantKey,
        providerId: currentUserKey,
        agreedPrice: validation.agreedPriceNaira,
        scheduledDate: validation.scheduledIso,
        description: validation.cleanDescription,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };

      const token = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
      const res = await fetch('/api/chat/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          roomId: activeHybridRoomId,
          listingId: listing.id,
          listingTitle: listing.title,
          senderKey: currentUserKey,
          senderName: profile.name || listing.sellerName,
          senderAvatarUrl: profile.avatarUrl || undefined,
          recipientKey: activeBuyerTarget.otherParticipantKey,
          recipientName: activeBuyerTarget.otherParticipantName,
          messageType: 'offer',
          offerId: offerObj.id,
          offer: offerObj,
          text: `Booking Offer: ${formatNaira(offerObj.agreedPrice)} • ${offerObj.description}`,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.message) {
        throw new Error(data?.error || 'Could not send booking offer.');
      }
      setOffersById((prev) => ({ ...prev, [offerObj.id]: offerObj }));
      setMessages((prev) => appendUniqueChatMessage(prev, data.message as SkillChatMessage));
      setShowOfferForm(false);
      setOfferDesc('');
    } catch (err: any) {
      setErrorText(err?.message || 'Could not send booking offer.');
    } finally {
      setIsSendingOffer(false);
    }
  };

  const handleAcceptAndPayOffer = async (offer: SkillBookingOffer) => {
    if (payingOfferId || offer.status !== 'pending') return;
    setPayingOfferId(offer.id);
    setErrorText(null);
    setInfoBanner(null);

    try {
      if (chatBackend === 'supabase' && isUuid(offer.id)) {
        const { data, error } = await supabase.rpc('pay_skill_offer', {
          p_offer_id: offer.id,
        });
        if (error) {
          throw new Error(error.message);
        }

        const updatedOffer: SkillBookingOffer = {
          ...offer,
          status: 'accepted',
          orderId: data?.order_id || offer.orderId,
          bookingId: data?.booking_id || offer.bookingId,
          paidAt: new Date().toISOString(),
        };
        setOffersById((prev) => ({ ...prev, [offer.id]: updatedOffer }));
        setInfoBanner(
          `Paid ${formatNaira(offer.agreedPrice)} into Spring Market Escrow (Order #${data?.order_number || ''}). Confirm delivery after service to release 95% to provider.`
        );
        onOfferPaid?.({
          offerId: offer.id,
          orderId: data?.order_id,
          orderNumber: data?.order_number,
          amountPaid: Number(data?.amount_paid ?? offer.agreedPrice),
          newBalance:
            typeof data?.new_balance === 'number' || typeof data?.new_balance === 'string'
              ? Number(data.new_balance)
              : undefined,
          listing,
          offer: updatedOffer,
        });
        return;
      }

      // Hybrid fallback check when listing is non-UUID demo/local item
      const walletBal = Number(profile.walletBalance || 0);
      if (walletBal < offer.agreedPrice) {
        throw new Error('Insufficient balance');
      }

      const localOrderId = `ord_offer_${Date.now()}`;
      const localOrderNumber = `SKO-${Math.floor(1000 + Math.random() * 9000)}`;
      const statusToken = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
      await fetch('/api/chat/offers/status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(statusToken ? { Authorization: `Bearer ${statusToken}` } : {}),
        },
        body: JSON.stringify({
          roomId: activeHybridRoomId,
          offerId: offer.id,
          status: 'accepted',
          orderId: localOrderId,
        }),
      });

      const updatedOffer: SkillBookingOffer = {
        ...offer,
        status: 'accepted',
        orderId: localOrderId,
        paidAt: new Date().toISOString(),
      };
      setOffersById((prev) => ({ ...prev, [offer.id]: updatedOffer }));
      setInfoBanner(
        `Paid ${formatNaira(offer.agreedPrice)} into Spring Market Escrow (Order #${localOrderNumber}).`
      );
      onOfferPaid?.({
        offerId: offer.id,
        orderId: localOrderId,
        orderNumber: localOrderNumber,
        amountPaid: offer.agreedPrice,
        newBalance: Math.max(0, walletBal - offer.agreedPrice),
        listing,
        offer: updatedOffer,
      });
    } catch (err: any) {
      const msg = String(err?.message || 'Could not pay booking offer.');
      if (/insufficient balance/i.test(msg)) {
        setErrorText(
          `Insufficient Spring Market Wallet balance (need ${formatNaira(offer.agreedPrice)}). Fund your wallet first.`
        );
      } else {
        setErrorText(msg);
      }
    } finally {
      setPayingOfferId(null);
    }
  };

  const handleUpdateOfferStatus = async (
    offer: SkillBookingOffer,
    nextStatus: 'declined' | 'cancelled'
  ) => {
    if (updatingOfferId || offer.status !== 'pending') return;
    setUpdatingOfferId(offer.id);
    setErrorText(null);
    try {
      if (chatBackend === 'supabase' && isUuid(offer.id)) {
        const { error } = await supabase
          .from('skill_offers')
          .update({ status: nextStatus, updated_at: new Date().toISOString() })
          .eq('id', offer.id);
        if (error) throw new Error(error.message);
      } else {
        const statusToken = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
        await fetch('/api/chat/offers/status', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(statusToken ? { Authorization: `Bearer ${statusToken}` } : {}),
          },
          body: JSON.stringify({
            roomId: activeHybridRoomId,
            offerId: offer.id,
            status: nextStatus,
          }),
        });
      }
      setOffersById((prev) => ({
        ...prev,
        [offer.id]: { ...offer, status: nextStatus },
      }));
    } catch (err: any) {
      setErrorText(err?.message || 'Could not update offer status.');
    } finally {
      setUpdatingOfferId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Chat with ${listing.sellerName}`}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white dark:bg-[#0B1340] rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-[#1E2E7A] h-[88vh] sm:h-[660px] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Chat Header */}
        <div className="bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-b-2 border-[#4CC417] text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {listing.sellerAvatarUrl ? (
              <OptimizedImage
                src={listing.sellerAvatarUrl}
                alt={listing.sellerName}
                cloudinaryWidth={96}
                wrapperClassName="relative w-10 h-10 rounded-full overflow-hidden border-2 border-[#4CC417]/70 flex-shrink-0 bg-[#14205C]"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-[#4CC417] text-[#0B1340] flex items-center justify-center font-extrabold text-sm border-2 border-white/25 flex-shrink-0">
                {listing.sellerName.charAt(0)}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-heading font-extrabold text-sm sm:text-base text-white truncate">
                  {isProvider
                    ? activeChatThread?.buyerName ||
                      activeBuyerTarget?.otherParticipantName ||
                      'Service Buyer Inquiries'
                    : listing.sellerName}
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    wsConnected
                      ? 'bg-[#4CC417]/20 text-[#6BE33A]'
                      : 'bg-white/10 text-white/75'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isFreeNow ? 'bg-[#4CC417]' : 'bg-red-500'
                    }`}
                  />
                  <span>{isFreeNow ? 'Free Now' : 'In Service'}</span>
                </span>
              </div>
              <p className="text-[11px] text-white/75 truncate">
                {listing.title} · Base Rate {formatNaira(listing.price)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {canProviderSendOffer && (
              <button
                type="button"
                onClick={() => setShowOfferForm((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold transition cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{showOfferForm ? 'Close Offer' : 'Send Offer'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close skill chat"
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Provider Multi-Buyer Thread Picker */}
        {isProvider &&
          ((chatBackend === 'supabase' && supabaseThreads.length > 0) ||
            (chatBackend === 'hybrid' && hybridThreads.length > 0)) && (
            <div className="px-4 py-2 bg-[#EEF2FB]/80 dark:bg-[#080E30] border-b border-slate-200 dark:border-[#1E2E7A] flex items-center gap-2 overflow-x-auto no-scrollbar flex-shrink-0">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex-shrink-0">
                Buyers:
              </span>
              {chatBackend === 'supabase'
                ? supabaseThreads.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setActiveChatThread(t);
                        void loadSupabaseThreadMessages(t, listing);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer flex-shrink-0 ${
                        activeChatThread?.id === t.id
                          ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340]'
                          : 'bg-white dark:bg-[#14205C] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#24368A] hover:border-[#0B1340]/40 dark:hover:border-[#4CC417]/60'
                      }`}
                    >
                      {t.buyerName || 'Market Buyer'}
                    </button>
                  ))
                : hybridThreads.map((t) => (
                    <button
                      key={t.roomId}
                      type="button"
                      onClick={() => setSelectedHybridRoomId(t.roomId)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer flex-shrink-0 ${
                        activeHybridRoomId === t.roomId
                          ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340]'
                          : 'bg-white dark:bg-[#14205C] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#24368A] hover:border-[#0B1340]/40 dark:hover:border-[#4CC417]/60'
                      }`}
                    >
                      {t.otherParticipantName}
                    </button>
                  ))}
            </div>
          )}

        {/* Service Info Bar */}
        <div className="px-4 py-2 bg-[#EEF2FB] dark:bg-[#14205C] border-b border-[#C6D2EC] dark:border-[#24368A] flex items-center justify-between gap-2 text-[11px] text-slate-700 dark:text-slate-300 flex-shrink-0">
          <span className="inline-flex items-center gap-1 truncate font-medium">
            <MapPin className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A] flex-shrink-0" />
            <span className="truncate">{listing.locationDetails}</span>
          </span>
          <span className="inline-flex items-center gap-1 font-bold text-[#0B1340] dark:text-[#6BE33A] flex-shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[#2A7D0E] dark:text-[#6BE33A]" />
            <span>5% Spring Market Escrow</span>
          </span>
        </div>

        {/* Provider Custom Booking Offer Card Composer */}
        {canProviderSendOffer && showOfferForm && (
          <form
            onSubmit={handleSendBookingOffer}
            className="p-3.5 sm:p-4 bg-[#EEF2FB] dark:bg-[#080E30] border-b border-[#C6D2EC] dark:border-[#1E2E7A] space-y-2.5 flex-shrink-0"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-heading font-extrabold text-xs text-[#0B1340] dark:text-slate-100 uppercase tracking-wide flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A]" />
                <span>Send Structured Booking Offer Card</span>
              </h3>
              <span className="text-[10px] font-bold text-[#2A7D0E] dark:text-[#6BE33A]">
                95% to you · 5% Escrow fee
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 mb-1">
                  Agreed Price (₦) *
                </label>
                <input
                  type="number"
                  min={1}
                  step={50}
                  required
                  value={offerPrice}
                  onChange={(e) => setOfferPrice(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A] text-xs font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 mb-1">
                  Scheduled Date &amp; Time *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={offerDate}
                  onChange={(e) => setOfferDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A] text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 mb-1">
                Agreed Scope &amp; Meetup Location *
              </label>
              <textarea
                rows={2}
                required
                minLength={3}
                maxLength={1000}
                value={offerDesc}
                onChange={(e) => setOfferDesc(e.target.value)}
                placeholder="e.g., Full service session after Sunday service or home visit. Includes materials."
                className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
              />
            </div>

            {offerValidationError && (
              <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">{offerValidationError}</p>
            )}

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[11px] text-slate-600 dark:text-slate-300 font-medium tabular-nums">
                Your 95% payout:{' '}
                <strong className="text-[#2A7D0E] dark:text-[#6BE33A]">
                  {formatNaira(offerPreviewSplit.sellerPayout95)}
                </strong>
              </span>
              <button
                type="submit"
                disabled={isSendingOffer}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] disabled:opacity-60 text-[#0B1340] text-xs font-extrabold shadow-xs transition cursor-pointer"
              >
                {isSendingOffer ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>Send Booking Offer</span>
              </button>
            </div>
          </form>
        )}

        {/* Messages & Booking Offer Cards Thread */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F8FAFC] dark:bg-[#060A24]">
          {isLoading && messages.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[#0B1340] dark:text-[#6BE33A]" />
              <span className="text-xs font-medium">Loading private service chat...</span>
            </div>
          ) : isProvider && !canProviderSendOffer ? (
            <div className="py-10 px-4 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] flex items-center justify-center">
                <MessageCircle className="w-6 h-6" />
              </div>
              <h3 className="font-heading font-bold text-sm text-slate-900 dark:text-slate-100">
                No Member Inquiries Yet
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                When a Wordspring member clicks &ldquo;Chat to Book / Negotiate&rdquo; on your service, their message will appear here so you can send a custom Booking Offer Card.
              </p>
            </div>
          ) : messages.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] flex items-center justify-center">
                <MessageCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-heading font-bold text-sm text-slate-900 dark:text-slate-100">
                  Negotiate &amp; Book with {listing.sellerName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs mx-auto leading-relaxed">
                  Services cannot be added to basket. Agree on price &amp; date here, then pay safely into 5% Spring Market Escrow once {listing.sellerName.split(' ')[0]} sends a Booking Offer Card.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void handleSendMessage(q)}
                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#14205C] hover:bg-[#ECFBE5] dark:hover:bg-[#1D2B6F] border border-slate-200 dark:border-[#24368A] hover:border-[#4CC417] text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:text-[#0B1340] dark:hover:text-[#6BE33A] transition cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isMine =
                chatBackend === 'supabase'
                  ? msg.senderKey === profile.id
                  : msg.senderKey.toLowerCase() === currentUserKey.toLowerCase();
              const timeLabel = new Date(msg.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
              const liveOffer =
                (msg.offerId && offersById[msg.offerId]) || msg.offer || null;

              if (msg.messageType === 'offer' && liveOffer) {
                const isBuyerForOffer =
                  chatBackend === 'supabase'
                    ? liveOffer.buyerId === profile.id
                    : !isProvider;
                const isPending = liveOffer.status === 'pending';
                const isAccepted = liveOffer.status === 'accepted';
                const split = calculateSkillEscrowSplit(liveOffer.agreedPrice);
                const formattedScheduled = new Date(liveOffer.scheduledDate).toLocaleString(
                  'en-NG',
                  {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  }
                );

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div className="w-full max-w-[92%] sm:max-w-[86%] bg-white dark:bg-[#0B1340] rounded-2xl border-2 border-[#0B1340]/20 dark:border-[#4CC417]/50 shadow-sm overflow-hidden">
                      {/* Offer Card Header */}
                      <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#0B1340] to-[#14205C] border-b border-[#4CC417]/40 text-white flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <FileText className="w-4 h-4 text-[#4CC417] flex-shrink-0" />
                          <span className="font-heading font-extrabold text-xs truncate">
                            Booking Offer Card
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide flex-shrink-0 ${
                            isAccepted
                              ? 'bg-[#4CC417] text-[#0B1340]'
                              : isPending
                              ? 'bg-white text-[#0B1340]'
                              : 'bg-slate-600 text-slate-200'
                          }`}
                        >
                          {isAccepted
                            ? 'Paid • In Escrow'
                            : liveOffer.status.toUpperCase()}
                        </span>
                      </div>

                      {/* Offer Card Details */}
                      <div className="p-3.5 space-y-2.5 text-xs">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                            Agreed Price
                          </span>
                          <span className="font-heading font-black text-lg text-[#0B1340] dark:text-[#6BE33A] tabular-nums">
                            {formatNaira(liveOffer.agreedPrice)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 bg-[#EEF2FB]/70 dark:bg-[#14205C] px-2.5 py-1.5 rounded-xl border border-[#C6D2EC] dark:border-[#24368A]">
                          <Calendar className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A] flex-shrink-0" />
                          <span className="font-semibold">{formattedScheduled}</span>
                        </div>

                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                          {liveOffer.description}
                        </p>

                        <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between pt-1 border-t border-slate-100 dark:border-[#1E2E7A]">
                          <span className="inline-flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3 text-[#2A7D0E] dark:text-[#6BE33A]" />
                            <span>
                              Escrow: {formatNaira(split.sellerPayout95)} (95%) provider /{' '}
                              {formatNaira(split.platformFee5)} (5%) fee
                            </span>
                          </span>
                        </div>

                        {/* Buyer Action: Accept & Pay into Escrow */}
                        {isBuyerForOffer && isPending && (
                          <div className="pt-1 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={payingOfferId === liveOffer.id}
                              onClick={() => void handleAcceptAndPayOffer(liveOffer)}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] disabled:opacity-60 text-[#0B1340] font-extrabold text-xs shadow-sm transition cursor-pointer"
                            >
                              {payingOfferId === liveOffer.id ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Paying into Escrow...</span>
                                </>
                              ) : (
                                <>
                                  <ShieldCheck className="w-4 h-4" />
                                  <span>Accept &amp; Pay into Escrow</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={updatingOfferId === liveOffer.id}
                              onClick={() => void handleUpdateOfferStatus(liveOffer, 'declined')}
                              className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#14205C] hover:bg-red-50 dark:hover:bg-red-950/50 text-slate-700 dark:text-slate-200 hover:text-red-700 dark:hover:text-red-400 font-bold text-xs transition cursor-pointer"
                            >
                              Decline
                            </button>
                          </div>
                        )}

                        {/* Provider Pending Controls */}
                        {!isBuyerForOffer && isPending && (
                          <div className="pt-1 flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-[#0B1340] dark:text-[#6BE33A] font-semibold">
                              Waiting for buyer payment into escrow...
                            </span>
                            <button
                              type="button"
                              disabled={updatingOfferId === liveOffer.id}
                              onClick={() => void handleUpdateOfferStatus(liveOffer, 'cancelled')}
                              className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline font-bold cursor-pointer"
                            >
                              <Ban className="w-3 h-3" />
                              <span>Cancel</span>
                            </button>
                          </div>
                        )}

                        {/* Accepted Confirmation State */}
                        {isAccepted && (
                          <div className="p-2.5 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 flex items-center justify-between gap-2 text-[11px] text-[#2A7D0E] dark:text-[#6BE33A]">
                            <span className="inline-flex items-center gap-1.5 font-bold">
                              <CheckCircle2 className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0" />
                              <span>
                                Locked in Escrow. Confirm delivery in Orders when completed.
                              </span>
                            </span>
                            {onOpenOrders && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenOrders();
                                }}
                                className="inline-flex items-center gap-1 font-extrabold text-[#0B1340] dark:text-white hover:underline flex-shrink-0 cursor-pointer"
                              >
                                <span>Orders</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 px-1 tabular-nums">
                      {isMine ? 'You' : msg.senderName} · {timeLabel}
                    </span>
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[82%] px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words shadow-2xs ${
                      isMine
                        ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] rounded-br-sm font-medium'
                        : 'bg-white dark:bg-[#14205C] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-[#24368A] rounded-bl-sm'
                    }`}
                  >
                    {msg.text}
                  </div>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 px-1 tabular-nums">
                    {isMine ? 'You' : msg.senderName} · {timeLabel}
                  </span>
                </div>
              );
            })
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Success / Info notice */}
        {infoBanner && (
          <div className="px-4 py-2.5 bg-[#ECFBE5] dark:bg-[#102B14]/70 border-t border-[#B9EAA5] dark:border-[#2A7D0E]/60 text-xs font-semibold text-[#2A7D0E] dark:text-[#6BE33A] flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0" />
              <span>{infoBanner}</span>
            </span>
            {onOpenOrders && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOrders();
                }}
                className="px-2.5 py-1 rounded-lg bg-[#4CC417] text-[#0B1340] text-[11px] font-extrabold flex-shrink-0 cursor-pointer"
              >
                Open Orders
              </button>
            )}
          </div>
        )}

        {/* Error notice */}
        {errorText && (
          <div className="px-4 py-2.5 bg-red-50 dark:bg-red-950/50 border-t border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorText}</span>
            </span>
            {onOpenWallet && /wallet|balance/i.test(errorText) && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenWallet();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] text-[11px] font-bold flex-shrink-0 cursor-pointer"
              >
                <Wallet className="w-3 h-3" />
                <span>Fund Wallet</span>
              </button>
            )}
          </div>
        )}

        {/* Message Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendMessage(draft);
          }}
          className="p-3 sm:p-4 bg-white dark:bg-[#0B1340] border-t border-slate-200 dark:border-[#1E2E7A] flex items-center gap-2 flex-shrink-0"
        >
          <input
            ref={inputRef}
            type="text"
            value={draft}
            disabled={isProvider && !canProviderSendOffer}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              isProvider
                ? canProviderSendOffer
                  ? 'Reply to buyer or tap Send Offer above...'
                  : 'Waiting for a member message...'
                : `Message ${listing.sellerName.split(' ')[0]} to book or negotiate...`
            }
            maxLength={1000}
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#14205C] focus:bg-white dark:focus:bg-[#14205C] border border-slate-200 dark:border-[#24368A] focus:border-[#4CC417] text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none transition disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!draft.trim() || isSending || (isProvider && !canProviderSendOffer)}
            aria-label="Send message"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] disabled:bg-slate-300 dark:disabled:bg-[#14205C] text-[#0B1340] disabled:text-slate-500 font-extrabold text-xs sm:text-sm transition cursor-pointer disabled:cursor-not-allowed flex-shrink-0"
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
