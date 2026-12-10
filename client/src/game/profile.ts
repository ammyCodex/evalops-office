// Who the player is (saved on this device): name, character and Amisha's outfit.
import { CHAR_BY_ID, OUTFITS, variantOf } from '../chars';
import { isOwner } from '../net/owner';
import { store } from '../ui/dom';

export const me = {
  name: store.get<string>('evalops-name', ''),
  char: ((c: string) => (CHAR_BY_ID[c] ? c : 'avatar-01'))(store.get<string>('evalops-char', 'avatar-01')),
  outfit: ((o: string) => (OUTFITS[o] ? o : 'hoodie'))(store.get<string>('evalops-outfit', 'hoodie')),
};
export function saveProfile(name: string, char: string, outfit: string) {
  Object.assign(me, { name, char, outfit });
  store.set('evalops-name', name); store.set('evalops-char', char); store.set('evalops-outfit', outfit);
}
/** what everyone sees: Amisha only with owner proof, otherwise she is shown as another character */
export const myVariant = () => (me.char === 'amisha' && !isOwner() ? 'avatar-01' : variantOf(me.char, me.outfit));
export const profile = () => ({ name: me.name || 'Engineer', char: me.char === 'amisha' && !isOwner() ? 'avatar-01' : me.char, outfit: me.outfit });

export const ROOM = new URLSearchParams(location.search).get('room')?.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24) || 'lobby';
export const newRoomName = () => Math.random().toString(36).slice(2, 8);
/** run before leaving this floor for good (tells the server to free the desk now) */
export const leaveHooks: (() => void)[] = [];
export const goToRoom = (room: string) => { leaveHooks.forEach(f => f()); location.search = '?room=' + encodeURIComponent(room.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24) || newRoomName()); };
