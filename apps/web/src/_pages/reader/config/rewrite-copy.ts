import type { Catalog } from '@/shared/lib/i18n';
import { continuationCopy } from './continuation-copy';

export const rewriteCopy = {
  ...continuationCopy,
  title: [
    'Переписать главу {number}',
    'Rewrite chapter {number}',
    'Reescribir capítulo {number}',
    'Reescrever capítulo {number}',
  ],
  rewrite: [
    'Переписать главу',
    'Rewrite chapter',
    'Reescribir capítulo',
    'Reescrever capítulo',
  ],
  label: [
    'Что изменить?',
    'What should change?',
    '¿Qué cambiar?',
    'O que mudar?',
  ],
  start: [
    'Подготовить другой вариант',
    'Prepare another version',
    'Preparar otra versión',
    'Preparar outra versão',
  ],
  placeholder: [
    'Например: больше диалогов, другой финал, сохранить основные события.',
    'For example: more dialogue, a different ending, keep the main events.',
    'Por ejemplo: más diálogos, otro final, conservar los hechos principales.',
    'Por exemplo: mais diálogos, outro final, manter os acontecimentos principais.',
  ],
  resultHint: [
    'Прежний текст останется до вашего выбора. Отказ от нового варианта не возвращает потраченную главу.',
    'The current text stays until you choose. Keeping it does not refund the chapter spent.',
    'El texto actual se conserva hasta que elijas. Rechazar la nueva versión no devuelve el capítulo gastado.',
    'O texto atual permanece até sua escolha. Recusar a nova versão não devolve o capítulo gasto.',
  ],
  starting: [
    'Готовим новый вариант…',
    'Preparing new version…',
    'Preparando nueva versión…',
    'Preparando nova versão…',
  ],
  waiting: [
    'Готовим другой вариант',
    'Preparing another version',
    'Preparando otra versión',
    'Preparando outra versão',
  ],
  failed: [
    'Не удалось подготовить другой вариант. Прежний текст и пожелания сохранены, баланс не потрачен.',
    'Could not prepare another version. The current text and instructions are saved; no balance was spent.',
    'No se pudo preparar otra versión. Se conservan el texto y las indicaciones; no se gastó saldo.',
    'Não foi possível preparar outra versão. O texto e as instruções foram preservados; nenhum saldo foi gasto.',
  ],
  back: [
    'Вернуться к продолжению',
    'Back to continuation',
    'Volver a continuar',
    'Voltar à continuação',
  ],
  current: ['Текущий текст', 'Current text', 'Texto actual', 'Texto atual'],
  alternative: ['Новый вариант', 'New version', 'Nueva versión', 'Nova versão'],
  compare: [
    'Сравнение вариантов главы',
    'Compare chapter versions',
    'Comparar versiones',
    'Comparar versões',
  ],
  choose: [
    'Выберите вариант главы',
    'Choose a chapter version',
    'Elige una versión',
    'Escolha uma versão',
  ],
  hint: [
    'Новый вариант ещё не заменил главу. Переключайтесь между текстами, затем выберите. Потраченная глава баланса не возвращается при отказе от варианта.',
    'The new version has not replaced the chapter. Switch between texts, then choose. Keeping the current text does not refund the balance chapter.',
    'La nueva versión aún no reemplaza el capítulo. Compara los textos y elige. Conservar el actual no devuelve el capítulo de saldo.',
    'A nova versão ainda não substituiu o capítulo. Compare os textos e escolha. Manter o atual não devolve o capítulo do saldo.',
  ],
  accept: [
    'Использовать новый вариант',
    'Use new version',
    'Usar nueva versión',
    'Usar nova versão',
  ],
  keep: [
    'Оставить прежний',
    'Keep current text',
    'Conservar el actual',
    'Manter o atual',
  ],
  deciding: [
    'Сохраняем выбор…',
    'Saving choice…',
    'Guardando elección…',
    'Salvando escolha…',
  ],
  decisionUnknown: [
    'Не удалось подтвердить выбор. Проверьте прежний запрос, прежде чем выбирать или запускать генерацию.',
    'Could not confirm your choice. Check the previous request before choosing or generating again.',
    'No se pudo confirmar la elección. Comprueba la solicitud anterior antes de elegir o generar de nuevo.',
    'Não foi possível confirmar a escolha. Verifique a solicitação anterior antes de escolher ou gerar novamente.',
  ],
  decisionConflict: [
    'Глава или выбор изменились в другой вкладке. Загрузите актуальную версию.',
    'The chapter or choice changed in another tab. Load the current version.',
    'El capítulo o la elección cambió en otra pestaña. Carga la versión actual.',
    'O capítulo ou a escolha mudou em outra aba. Carregue a versão atual.',
  ],
  pending: [
    'Новый вариант ждёт выбора',
    'New version awaits your choice',
    'La nueva versión espera tu elección',
    'A nova versão aguarda sua escolha',
  ],
} satisfies Catalog;
