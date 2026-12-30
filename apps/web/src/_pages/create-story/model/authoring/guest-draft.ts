import {
  creationInputSchema,
  type CreationInput,
} from '@fanfy/api-contracts/authoring';

const key = 'fanfy:guest-creation:v1';

export function readGuestDraft() {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? creationInputSchema.parse(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function storeGuestDraft(input: CreationInput | null) {
  try {
    if (input) sessionStorage.setItem(key, JSON.stringify(input));
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
