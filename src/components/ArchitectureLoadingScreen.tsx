interface ArchitectureLoadingScreenProps {
  readonly message?: string
  readonly error?: string | null
  readonly onRetry?: () => void
  readonly onContinue?: () => void
  readonly onHome?: () => void
}

export function ArchitectureLoadingScreen({
  message = 'Mio sedang menyiapkan dunia bangunmu…',
  error,
  onRetry,
  onContinue,
  onHome,
}: ArchitectureLoadingScreenProps) {
  return (
    <div className={`architecture-boot-screen${error ? ' has-error' : ''}`} data-testid="architecture-loading" role={error ? 'alert' : 'status'} aria-busy={!error}>
      <div className="architecture-boot-card">
        <div className="architecture-boot-mascot" aria-hidden="true">🐈</div>
        <p className="architecture-boot-brand">MeowMath <span>·</span> Kota Mio</p>
        <h1>{error ? 'Dunia belum bisa dibuka' : 'Menyiapkan dunia…'}</h1>
        <p className="architecture-boot-message">{error ?? message}</p>
        {error ? (
          <div className="architecture-boot-actions">
            {onRetry ? <button type="button" onClick={onRetry}>Coba lagi</button> : null}
            {onContinue ? <button type="button" onClick={onContinue}>Lanjut tanpa galeri</button> : null}
            {onHome ? <button type="button" onClick={onHome}>Kembali ke beranda</button> : null}
          </div>
        ) : <div className="architecture-boot-progress" aria-hidden="true"><span /></div>}
      </div>
    </div>
  )
}
