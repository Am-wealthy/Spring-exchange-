import crypto from 'crypto';
import { getSupabaseAdmin } from './supabaseAdmin.ts';
import {
  appendUniqueChatMessage,
  normalizeParticipantKey,
  sanitizeChatText,
  type SkillChatMessage,
} from '../utils/skillChat.ts';

export interface ChatThreadSummary {
  roomId: string;
  listingId: string;
  listingTitle: string;
  otherParticipantKey: string;
  otherParticipantName: string;
  lastMessage: string;
  updatedAt: string;
}

const memoryRooms = new Map<string, SkillChatMessage[]>();

export function parseSkillRoomParticipants(roomId: string): {
  listingId: string;
  participants: string[];
} | null {
  const clean = roomId.trim();
  const match = clean.match(/^skill:([^:]+):(.+)::(.+)$/);
  if (!match) return null;
  return {
    listingId: match[1],
    participants: [normalizeParticipantKey(match[2]), normalizeParticipantKey(match[3])],
  };
}

export function userMatchesRoomParticipant(
  roomId: string,
  user: { id?: string; email?: string | null }
): boolean {
  const parsed = parseSkillRoomParticipants(roomId);
  if (!parsed) return false;
  const candidates = new Set<string>();
  if (user.email) candidates.add(normalizeParticipantKey(user.email));
  if (user.id) candidates.add(normalizeParticipantKey(user.id));
  if (candidates.size === 0) return false;
  return parsed.participants.some((part) => candidates.has(part));
}

function mapSupabaseRowToMessage(row: Record<string, any>): SkillChatMessage {
  const offer =
    row.offer_payload && typeof row.offer_payload === 'object'
      ? (row.offer_payload as SkillChatMessage['offer'])
      : undefined;
  return {
    id: String(row.id),
    clientMessageId:
      typeof row.client_message_id === 'string' ? row.client_message_id : undefined,
    roomId: String(row.room_id),
    listingId: String(row.listing_id || 'skill'),
    listingTitle: String(row.listing_title || 'Wordspring Skill'),
    senderKey: String(row.sender_key || '').toLowerCase(),
    senderName: String(row.sender_name || 'Wordspring Member'),
    senderAvatarUrl:
      typeof row.sender_avatar_url === 'string' && row.sender_avatar_url.trim()
        ? row.sender_avatar_url.trim()
        : undefined,
    recipientKey: String(row.recipient_key || '').toLowerCase(),
    recipientName: String(row.recipient_name || 'Skill Provider'),
    messageType: row.message_type === 'offer' ? 'offer' : 'text',
    offerId: typeof row.offer_id === 'string' ? row.offer_id : offer?.id,
    offer,
    text: String(row.content || ''),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function isMissingHybridTableError(err: { message?: string; code?: string } | null): boolean {
  if (!err) return false;
  const msg = String(err.message || '');
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    /hybrid_skill_messages|schema cache|does not exist/i.test(msg)
  );
}

export async function getChatRoomMessages(roomId: string): Promise<SkillChatMessage[]> {
  const cleanRoom = roomId.trim();
  if (!cleanRoom) return [];

  const admin = getSupabaseAdmin();
  if (admin) {
    const { data, error } = await admin
      .from('hybrid_skill_messages')
      .select('*')
      .eq('room_id', cleanRoom)
      .order('created_at', { ascending: true })
      .limit(200);

    if (!error && Array.isArray(data)) {
      return data.map(mapSupabaseRowToMessage);
    }
    if (error && !isMissingHybridTableError(error)) {
      console.warn('getChatRoomMessages Supabase warning:', error.message);
    }
  }

  return [...(memoryRooms.get(cleanRoom) || [])];
}

export async function getParticipantChatThreads(
  participantKey: string
): Promise<ChatThreadSummary[]> {
  const cleanKey = participantKey.trim().toLowerCase();
  if (!cleanKey) return [];

  const admin = getSupabaseAdmin();
  if (admin) {
    const { data, error } = await admin
      .from('hybrid_skill_messages')
      .select('*')
      .or(`sender_key.eq.${cleanKey},recipient_key.eq.${cleanKey}`)
      .order('created_at', { ascending: false })
      .limit(400);

    if (!error && Array.isArray(data)) {
      const seenRooms = new Map<string, ChatThreadSummary>();
      for (const row of data) {
        const msg = mapSupabaseRowToMessage(row);
        if (seenRooms.has(msg.roomId)) continue;
        const other =
          msg.senderKey.toLowerCase() === cleanKey
            ? { key: msg.recipientKey, name: msg.recipientName }
            : { key: msg.senderKey, name: msg.senderName };
        seenRooms.set(msg.roomId, {
          roomId: msg.roomId,
          listingId: msg.listingId,
          listingTitle: msg.listingTitle,
          otherParticipantKey: other.key,
          otherParticipantName: other.name,
          lastMessage: msg.text,
          updatedAt: msg.createdAt,
        });
      }
      return Array.from(seenRooms.values()).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
    }
    if (error && !isMissingHybridTableError(error)) {
      console.warn('getParticipantChatThreads Supabase warning:', error.message);
    }
  }

  const threads: ChatThreadSummary[] = [];
  for (const [roomId, msgs] of memoryRooms.entries()) {
    if (!Array.isArray(msgs) || msgs.length === 0) continue;
    const isMember = msgs.some(
      (m) => m.senderKey.toLowerCase() === cleanKey || m.recipientKey.toLowerCase() === cleanKey
    );
    if (!isMember) continue;

    const latest = msgs[msgs.length - 1];
    const other =
      latest.senderKey.toLowerCase() === cleanKey
        ? { key: latest.recipientKey, name: latest.recipientName }
        : { key: latest.senderKey, name: latest.senderName };

    threads.push({
      roomId,
      listingId: latest.listingId,
      listingTitle: latest.listingTitle,
      otherParticipantKey: other.key,
      otherParticipantName: other.name,
      lastMessage: latest.text,
      updatedAt: latest.createdAt,
    });
  }

  return threads.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export async function saveChatMessage(input: {
  roomId: string;
  clientMessageId?: string;
  listingId: string;
  listingTitle: string;
  senderUserId?: string;
  senderKey: string;
  senderName: string;
  senderAvatarUrl?: string;
  recipientKey: string;
  recipientName: string;
  messageType?: 'text' | 'offer';
  offerId?: string;
  offer?: SkillChatMessage['offer'];
  text: string;
}): Promise<{ message: SkillChatMessage; isDuplicate: boolean }> {
  const cleanRoom = input.roomId.trim();
  const cleanClientMsgId = input.clientMessageId?.trim() || undefined;
  const cleanText = sanitizeChatText(input.text) || 'Booking Offer Sent';
  const cleanSenderKey = input.senderKey.trim().toLowerCase();
  const cleanRecipientKey = input.recipientKey.trim().toLowerCase();
  const cleanSenderName = input.senderName.trim().slice(0, 80) || 'Wordspring Member';
  const cleanRecipientName = input.recipientName.trim().slice(0, 80) || 'Skill Provider';
  const cleanListingTitle = input.listingTitle.trim().slice(0, 140) || 'Wordspring Skill';
  const cleanListingId = input.listingId.trim().slice(0, 128) || 'skill';
  const msgType = input.messageType === 'offer' ? 'offer' : 'text';
  const resolvedOfferId = input.offerId?.trim() || input.offer?.id || undefined;

  const admin = getSupabaseAdmin();
  if (admin) {
    if (cleanClientMsgId) {
      const { data: dupRow } = await admin
        .from('hybrid_skill_messages')
        .select('*')
        .eq('room_id', cleanRoom)
        .eq('client_message_id', cleanClientMsgId)
        .maybeSingle();
      if (dupRow) {
        return { message: mapSupabaseRowToMessage(dupRow), isDuplicate: true };
      }
    }

    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const validSenderUuid =
      input.senderUserId && uuidPattern.test(input.senderUserId) ? input.senderUserId : null;

    const { data: insertedRow, error } = await admin
      .from('hybrid_skill_messages')
      .insert({
        client_message_id: cleanClientMsgId || null,
        room_id: cleanRoom,
        listing_id: cleanListingId,
        listing_title: cleanListingTitle,
        sender_user_id: validSenderUuid,
        sender_key: cleanSenderKey,
        sender_name: cleanSenderName,
        sender_avatar_url: input.senderAvatarUrl?.trim() || null,
        recipient_key: cleanRecipientKey,
        recipient_name: cleanRecipientName,
        message_type: msgType,
        offer_id: resolvedOfferId || null,
        offer_payload: input.offer ?? null,
        content: cleanText,
      })
      .select('*')
      .single();

    if (!error && insertedRow) {
      return { message: mapSupabaseRowToMessage(insertedRow), isDuplicate: false };
    }
    if (error && !isMissingHybridTableError(error)) {
      throw new Error(error.message || 'Could not persist chat message in Supabase.');
    }
  }

  const existing = memoryRooms.get(cleanRoom) || [];
  if (cleanClientMsgId) {
    const dup = existing.find((m) => m.clientMessageId === cleanClientMsgId);
    if (dup) {
      return { message: dup, isDuplicate: true };
    }
  }

  const msg: SkillChatMessage = {
    id: crypto.randomUUID(),
    clientMessageId: cleanClientMsgId,
    roomId: cleanRoom,
    listingId: cleanListingId,
    listingTitle: cleanListingTitle,
    senderKey: cleanSenderKey,
    senderName: cleanSenderName,
    senderAvatarUrl: input.senderAvatarUrl?.trim() || undefined,
    recipientKey: cleanRecipientKey,
    recipientName: cleanRecipientName,
    messageType: msgType,
    offerId: resolvedOfferId,
    offer: input.offer,
    text: cleanText,
    createdAt: new Date().toISOString(),
  };

  memoryRooms.set(cleanRoom, appendUniqueChatMessage(existing, msg).slice(-200));
  return { message: msg, isDuplicate: false };
}

export async function updateChatOfferStatus(
  roomId: string,
  offerId: string,
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired',
  orderId?: string | null
): Promise<SkillChatMessage | null> {
  const cleanRoom = roomId.trim();
  const cleanOfferId = offerId.trim();

  const admin = getSupabaseAdmin();
  if (admin) {
    const { data: rows, error } = await admin
      .from('hybrid_skill_messages')
      .select('*')
      .eq('room_id', cleanRoom)
      .eq('offer_id', cleanOfferId)
      .limit(1);

    if (!error && Array.isArray(rows) && rows.length > 0) {
      const target = mapSupabaseRowToMessage(rows[0]);
      if (target.offer) {
        const nextOffer = {
          ...target.offer,
          status,
          orderId: orderId ?? target.offer.orderId,
          paidAt: status === 'accepted' ? new Date().toISOString() : target.offer.paidAt,
        };
        const { data: updatedRow, error: upErr } = await admin
          .from('hybrid_skill_messages')
          .update({ offer_payload: nextOffer })
          .eq('id', rows[0].id)
          .select('*')
          .single();
        if (!upErr && updatedRow) {
          return mapSupabaseRowToMessage(updatedRow);
        }
      }
      return target;
    }
    if (error && !isMissingHybridTableError(error)) {
      console.warn('updateChatOfferStatus Supabase warning:', error.message);
    }
  }

  const list = memoryRooms.get(cleanRoom);
  if (!Array.isArray(list)) return null;
  let updatedMessage: SkillChatMessage | null = null;
  const nextList = list.map((msg) => {
    if (msg.offer && (msg.offer.id === cleanOfferId || msg.offerId === cleanOfferId)) {
      updatedMessage = {
        ...msg,
        offer: {
          ...msg.offer,
          status,
          orderId: orderId ?? msg.offer.orderId,
          paidAt: status === 'accepted' ? new Date().toISOString() : msg.offer.paidAt,
        },
      };
      return updatedMessage;
    }
    return msg;
  });
  if (updatedMessage) {
    memoryRooms.set(cleanRoom, nextList);
  }
  return updatedMessage;
}
