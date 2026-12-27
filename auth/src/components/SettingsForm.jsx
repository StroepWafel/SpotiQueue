import { SettingsSaveFooter } from '@/lib/settingsPanel'
import { Loading } from './Panel'
import Notice from './Notice'

export default function SettingsForm({ form, readOnly, children }) {
  return (
    <>
      <Notice>{form.error}</Notice>
      <Notice tone="success">{form.message}</Notice>
      {!form.ready ? (
        form.error ? null : <Loading />
      ) : (
        <form
          noValidate
          onSubmit={(e) => { e.preventDefault(); if (form.dirty) form.save() }}
          className={form.dirty ? 'pb-24' : undefined}
        >
          <fieldset disabled={readOnly} className="min-w-0 space-y-6 border-0 p-0">{children}</fieldset>
          <button type="submit" hidden aria-hidden tabIndex={-1} />
          <SettingsSaveFooter
            dirty={form.dirty && !readOnly}
            saving={form.saving}
            summary={`${form.changeCount} unsaved ${form.changeCount === 1 ? 'change' : 'changes'}`}
            onDiscard={form.discard}
            onSave={() => form.save()}
          />
        </form>
      )}
    </>
  )
}
