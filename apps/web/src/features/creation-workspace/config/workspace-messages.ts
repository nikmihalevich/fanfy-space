import type { Catalog } from '@/shared/lib/i18n';
export const workspaceMessages = {
  storage: [
    'Локальная копия недоступна. Последние изменения могут потеряться при закрытии вкладки; запуск заблокирован до сохранения ключа действия.',
    'Local backup is unavailable. Recent edits may be lost when closing the tab; starting is blocked until the action key can be saved.',
    'La copia local no está disponible. Los últimos cambios podrían perderse al cerrar; el inicio está bloqueado hasta guardar la clave de la acción.',
    'A cópia local não está disponível. Alterações recentes podem se perder ao fechar; o início está bloqueado até salvar a chave da ação.',
  ],
  conflict: [
    'Форму изменили в другом браузере. Локальный ввод сохранён отдельно; загрузите актуальную серверную версию.',
    'The form changed in another browser. Your input is kept separately; load the current server version.',
    'El formulario cambió en otro navegador. Tus datos se conservan aparte; carga la versión actual del servidor.',
    'O formulário mudou em outro navegador. Seus dados foram mantidos separadamente; carregue a versão atual do servidor.',
  ],
  damaged: [
    'Локальная копия недоступна или повреждена. Она не перезаписана автоматически.',
    'The local backup is unavailable or damaged. It was not overwritten automatically.',
    'La copia local no está disponible o está dañada. No se sobrescribió automáticamente.',
    'A cópia local está indisponível ou danificada. Ela não foi sobrescrita automaticamente.',
  ],
  expired: [
    'Сессия истекла. Войдите заново; серверный ввод и операция сохраняются.',
    'Your session expired. Sign in again; your server draft and operation are preserved.',
    'La sesión caducó. Inicia sesión de nuevo; el borrador y la operación se conservan.',
    'A sessão expirou. Entre novamente; o rascunho e a operação foram preservados.',
  ],
  unavailable: [
    'Не удалось проверить доступ и состояние. Личные данные скрыты до успешной проверки.',
    'Could not verify access and status. Private data is hidden until verification succeeds.',
    'No se pudo verificar el acceso y estado. Los datos privados permanecen ocultos hasta verificar.',
    'Não foi possível verificar o acesso e estado. Os dados privados ficam ocultos até a verificação.',
  ],
  saveConflict: [
    'Конфликт сохранения. Ввод не потерян; загрузите серверную версию.',
    'Saving conflict. Your input is preserved; load the server version.',
    'Conflicto al guardar. Tus datos se conservan; carga la versión del servidor.',
    'Conflito ao salvar. Seus dados foram preservados; carregue a versão do servidor.',
  ],
  saveFailed: [
    'Не удалось подтвердить сохранение. Проверьте состояние или повторите сохранение того же ввода.',
    'Saving is unconfirmed. Check the status or retry saving the same input.',
    'No se confirmó el guardado. Comprueba el estado o vuelve a guardar los mismos datos.',
    'O salvamento não foi confirmado. Verifique o estado ou salve novamente os mesmos dados.',
  ],
  required: [
    'Заполните название, фандом, мир и завязку.',
    'Fill in the title, fandom, world and premise.',
    'Completa el título, fandom, mundo y premisa.',
    'Preencha o título, fandom, mundo e premissa.',
  ],
  unfinishedTags: [
    'Выберите, предложите или уберите незавершённые метки.',
    'Select, suggest or remove unfinished tags.',
    'Elige, propón o elimina las etiquetas sin confirmar.',
    'Escolha, sugira ou remova as tags não confirmadas.',
  ],
  uncertain: [
    'Исход запуска неизвестен. Новое действие заблокировано; проверьте прежнее тем же ключом.',
    'The start outcome is unknown. A new action is blocked; check the original with the same key.',
    'Se desconoce el resultado del inicio. Otra acción está bloqueada; comprueba la anterior con la misma clave.',
    'O resultado do início é desconhecido. Uma nova ação está bloqueada; verifique a anterior com a mesma chave.',
  ],
  newFailed: [
    'Новая форма не подтверждена. Сначала обновите состояние; сохранённая книга не удаляется.',
    'The new form is unconfirmed. Refresh the status first; the saved book is not deleted.',
    'No se confirmó el nuevo formulario. Actualiza el estado; el libro guardado no se elimina.',
    'O novo formulário não foi confirmado. Atualize o estado; o livro salvo não é excluído.',
  ],
  noBalance: [
    'Недостаточно глав баланса. Покупки пока не подключены.',
    'Not enough balance chapters. Purchases are not connected yet.',
    'No hay capítulos suficientes. Las compras aún no están disponibles.',
    'Capítulos insuficientes. As compras ainda não estão disponíveis.',
  ],
  active: [
    'Уже готовится другая глава. Обновите состояние и откройте текущую операцию.',
    'Another chapter is already being prepared. Refresh and open the current operation.',
    'Ya se está preparando otro capítulo. Actualiza y abre la operación actual.',
    'Outro capítulo já está sendo preparado. Atualize e abra a operação atual.',
  ],
  forbidden: [
    'Недостаточно прав для выбранных параметров публикации. Обновите состояние.',
    'The selected publication settings are not permitted. Refresh the status.',
    'La configuración de publicación no está permitida. Actualiza el estado.',
    'As opções de publicação não são permitidas. Atualize o estado.',
  ],
  rejected: [
    'Запуск отклонён. Обновите состояние перед новым действием.',
    'Start was rejected. Refresh before a new action.',
    'Se rechazó el inicio. Actualiza antes de una nueva acción.',
    'O início foi recusado. Atualize antes de uma nova ação.',
  ],
} satisfies Catalog;
