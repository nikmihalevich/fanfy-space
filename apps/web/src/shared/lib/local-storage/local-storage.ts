// Ошибки чтения и записи обрабатывает сценарий: копия может быть обязательна до отправки.
export function readLocalText(key: string) {
  return localStorage.getItem(key);
}

export function writeLocalText(key: string, value: string) {
  localStorage.setItem(key, value);
}

export function readLocalJson<T>(key: string, parse: (value: unknown) => T) {
  const raw = readLocalText(key);
  return raw ? parse(JSON.parse(raw)) : null;
}

export function writeLocalJson(key: string, value: object) {
  writeLocalText(key, JSON.stringify(value));
}

export function tryRemoveMatchingJson(key: string, value: object) {
  try {
    // Пока ждали ответ, другая вкладка могла записать новый запрос.
    if (readLocalText(key) === JSON.stringify(value))
      localStorage.removeItem(key);
  } catch {
    // После окончательного ответа сервера сбой очистки не меняет результат операции.
  }
}
