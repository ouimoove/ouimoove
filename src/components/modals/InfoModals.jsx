import { useState, useEffect } from 'react'
import { Modal, ModalHeader, ModalBody } from '../Modal.jsx'
import { clickable } from '../../utils/helpers.js'
import { Icon } from '../Icon.jsx'
import { STEPS, FAQS } from '../../data/content.js'

/* ════════════════════════════════════════════════════════════
   Shared bits
   ════════════════════════════════════════════════════════════ */
const card = {
  background: 'var(--bg)',
  border: '1px solid var(--line)',
  borderRadius: 12,
  padding: '16px 20px',
}
const primaryBtn = {
  display: 'inline-flex', alignItems: 'center', gap: 8,
  background: 'var(--orange)',
  color: 'var(--plum)', border: 'none', borderRadius: 12,
  height: 44, padding: '0 20px', fontWeight: 600, fontSize: '0.9375rem',
  cursor: 'pointer', fontFamily: 'var(--font-body)',
}
const ghostBtn = {
  display: 'inline-flex', alignItems: 'center', gap: 8,
  background: '#fff', color: 'var(--plum)',
  border: '1px solid var(--line)', borderRadius: 12,
  height: 44, padding: '0 18px', fontWeight: 500, fontSize: '0.9375rem',
  cursor: 'pointer', fontFamily: 'var(--font-body)',
}

/* ════════════════════════════════════════════════════════════
   Onboarding — explains the concept to new users
   ════════════════════════════════════════════════════════════ */
export function OnboardingModal({ open, onClose }) {
  const [step, setStep] = useState(0)
  const isLast = step === STEPS.length - 1
  const s = STEPS[step]

  const finish = () => { setStep(0); onClose() }

  return (
    <Modal open={open} onClose={finish}>
      <ModalBody>
        <div style={{ textAlign: 'center', padding: '8px 4px 4px' }}>
          <div style={{
            width: 56, height: 56, borderRadius: 14, margin: '0 auto 20px', fontSize: '1.5rem',
            color: 'var(--purple)', background: 'var(--lilac)',
            display: 'grid', placeItems: 'center',
          }}><Icon glyph={s.emoji} /></div>
          <h2 style={{
            fontFamily: 'var(--font-display)', fontWeight: 600,
            fontSize: '1.5rem', lineHeight: 1.2, marginBottom: 8, color: 'var(--plum)',
          }}>{s.title}</h2>
          <p style={{
            color: 'var(--text2)', fontSize: '0.9375rem', lineHeight: 1.6,
            maxWidth: 420, margin: '0 auto 24px',
          }}>{s.text}</p>

          {/* progress */}
          <div style={{ display: 'flex', gap: 6, justifyContent: 'center', marginBottom: 24 }}>
            {STEPS.map((_, i) => (
              <span key={i} {...clickable(() => setStep(i))} aria-label={`Étape ${i + 1}`} style={{
                width: 24, height: 4, borderRadius: 2,
                background: i <= step ? 'var(--purple)' : '#e3dbd2',
                cursor: 'pointer', transition: 'background-color .2s',
              }} />
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            {step > 0 && (
              <button style={ghostBtn} onClick={() => setStep(step - 1)}>Précédent</button>
            )}
            {isLast ? (
              <button style={primaryBtn} onClick={finish}>Voir les événements</button>
            ) : (
              <button style={primaryBtn} onClick={() => setStep(step + 1)}>Suivant</button>
            )}
          </div>

          {!isLast && (
            <button onClick={finish} style={{
              background: 'none', border: 'none', color: 'var(--muted)',
              fontSize: '0.875rem', cursor: 'pointer', marginTop: 16, padding: 4,
              fontFamily: 'var(--font-body)',
            }}>Passer l’introduction</button>
          )}
        </div>
      </ModalBody>
    </Modal>
  )
}

/* ════════════════════════════════════════════════════════════
   FAQ — accordion
   ════════════════════════════════════════════════════════════ */
function FaqItem({ q, a, open, onToggle }) {
  return (
    <div style={{ ...card, background: '#fff', padding: 0, marginBottom: 12, overflow: 'hidden' }}>
      <button onClick={onToggle} style={{
        width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 12, padding: '14px 16px', background: 'transparent', border: 'none',
        cursor: 'pointer', textAlign: 'left', fontFamily: 'var(--font-body)',
        fontSize: '0.98rem', fontWeight: 600, color: 'var(--plum)',
      }}>
        <span>{q}</span>
        <span style={{
          color: 'var(--muted)', display: 'grid', flexShrink: 0,
          transform: open ? 'rotate(45deg)' : 'none', transition: 'transform .2s',
        }}><Icon name="plus" size={18} /></span>
      </button>
      {open && (
        <p style={{
          padding: '0 16px 16px', color: 'var(--muted)',
          fontSize: '0.9rem', lineHeight: 1.6,
        }}>{a}</p>
      )}
    </div>
  )
}

export function FaqModal({ open, onClose, onContact }) {
  const [openIdx, setOpenIdx] = useState(0)
  return (
    <Modal open={open} onClose={onClose} size="lg">
      <ModalHeader title="Questions fréquentes" subtitle="Tout ce qu’il faut savoir sur OuiMoove" />
      <ModalBody>
        {FAQS.map((f, i) => (
          <FaqItem key={i} q={f.q} a={f.a} open={openIdx === i} onToggle={() => setOpenIdx(openIdx === i ? -1 : i)} />
        ))}
        <div style={{ ...card, textAlign: 'center', marginTop: 16 }}>
          <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginBottom: 12 }}>
            Vous ne trouvez pas votre réponse ?
          </p>
          <button style={primaryBtn} onClick={onContact}>Nous contacter</button>
        </div>
      </ModalBody>
    </Modal>
  )
}

/* ════════════════════════════════════════════════════════════
   Contact form
   ════════════════════════════════════════════════════════════ */
const fieldLabel = { display: 'block', fontSize: '0.82rem', color: 'var(--muted)', marginBottom: 6 }
const fieldInput = {
  width: '100%', background: 'var(--bg3)', border: '1px solid var(--border)',
  borderRadius: 10, padding: '10px 14px', color: 'var(--text)',
  fontFamily: 'var(--font-body)', fontSize: '0.9rem', outline: 'none',
}

export function ContactModal({ open, onClose, onSubmit, user, toast }) {
  const [name, setName]       = useState('')
  const [email, setEmail]     = useState('')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent]       = useState(false)

  // prefill from logged-in user when the modal opens
  useEffect(() => {
    if (open && user) {
      setName(n => n || user.name || '')
      setEmail(e => e || user.email || '')
    }
  }, [open, user])

  const reset = () => { setSubject(''); setMessage(''); setSent(false) }

  const submit = async () => {
    if (!name.trim() || !email.trim() || !message.trim()) {
      toast?.('Veuillez remplir tous les champs requis.', 'error'); return
    }
    setLoading(true)
    const res = await onSubmit({ name, email, subject, message })
    setLoading(false)
    if (res?.ok) { setSent(true) }
    else { toast?.(res?.error || "Impossible d'envoyer le message.", 'error') }
  }

  const close = () => { reset(); onClose() }

  return (
    <Modal open={open} onClose={close}>
      <ModalHeader title="Contactez-nous" subtitle="Une question, un souci ? Écrivez-nous." />
      <ModalBody>
        {sent ? (
          <div style={{ textAlign: 'center', padding: '24px 8px' }}>
            <div style={{ fontSize: '3rem', marginBottom: 12 }}><Icon name="checkCircle" /></div>
            <h3 style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '1.2rem', marginBottom: 8 }}>
              Message envoyé !
            </h3>
            <p style={{ color: 'var(--muted)', fontSize: '0.92rem', lineHeight: 1.6, maxWidth: 360, margin: '0 auto 20px' }}>
              Merci de nous avoir écrit. Notre équipe vous répondra par email dans les plus brefs délais.
            </p>
            <button style={primaryBtn} onClick={close}>Fermer</button>
          </div>
        ) : (
          <>
            <div style={{ marginBottom: 14 }}>
              <label style={fieldLabel} htmlFor="contact-name">Nom complet *</label>
              <input id="contact-name" autoComplete="name" style={fieldInput} value={name} onChange={e => setName(e.target.value)} placeholder="Votre nom" maxLength={100} />
            </div>
            <div style={{ marginBottom: 14 }}>
              <label style={fieldLabel} htmlFor="contact-email">Email *</label>
              <input id="contact-email" autoComplete="email" style={fieldInput} type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="vous@email.com" maxLength={254} />
            </div>
            <div style={{ marginBottom: 14 }}>
              <label style={fieldLabel} htmlFor="contact-subject">Sujet</label>
              <input id="contact-subject" style={fieldInput} value={subject} onChange={e => setSubject(e.target.value)} placeholder="Objet de votre message" maxLength={150} />
            </div>
            <div style={{ marginBottom: 18 }}>
              <label style={fieldLabel} htmlFor="contact-message">Message *</label>
              <textarea id="contact-message" style={{ ...fieldInput, minHeight: 120, resize: 'vertical' }} value={message} onChange={e => setMessage(e.target.value)} placeholder="Comment pouvons-nous vous aider ?" maxLength={5000} />
            </div>
            <button style={{ ...primaryBtn, width: '100%', opacity: loading ? 0.6 : 1 }} onClick={submit} disabled={loading}>
              {loading ? 'Envoi…' : 'Envoyer le message'}
            </button>
            <p style={{ textAlign: 'center', color: 'var(--muted)', fontSize: '0.8rem', marginTop: 14 }}>
              Ou écrivez-nous directement à{' '}
              <a href="mailto:ouimoovellc@gmail.com" style={{ color: 'var(--purple3)', fontWeight: 600 }}>ouimoovellc@gmail.com</a>
            </p>
          </>
        )}
      </ModalBody>
    </Modal>
  )
}

/* ════════════════════════════════════════════════════════════
   Terms & conditions — shared body reused by the signup form
   ════════════════════════════════════════════════════════════ */
export const TERMS_SECTIONS = [
  ['1. Acceptation des conditions',
    "En créant un compte ou en utilisant OuiMoove, vous acceptez les présentes conditions générales d’utilisation. Si vous n’êtes pas d’accord, merci de ne pas utiliser la plateforme."],
  ['2. Votre compte',
    "Vous êtes responsable de l’exactitude des informations de votre compte et de la confidentialité de vos identifiants. Vous devez avoir l’âge légal pour acheter des billets."],
  ['3. Billets et paiements',
    "OuiMoove met en relation les organisateurs et le public. Les billets sont payés via nos partenaires de paiement (Tmoney, Flooz, carte bancaire). Un maximum de 10 billets par commande s’applique. Votre billet électronique (QR code) doit être présenté à l’entrée. Pour les organisateurs : OuiMoove perçoit une commission de 10 % sur le prix de chaque billet payant vendu, frais de paiement inclus, déduite des recettes reversées à l’organisateur. Les billets gratuits ne donnent lieu à aucune commission."],
  ['4. Revente entre utilisateurs',
    "Le Marché de revente permet de revendre un billet que vous ne pouvez plus utiliser. Le prix est fixé par le vendeur. OuiMoove n’est pas responsable des transactions entre utilisateurs au-delà de la sécurisation du transfert du billet."],
  ['5. Remboursements',
    "Les conditions de remboursement relèvent de chaque organisateur. En cas d’annulation d’un événement, OuiMoove facilite le traitement des demandes mais n’est pas l’organisateur de l’événement."],
  ['6. Organisateurs',
    "Les organisateurs sont seuls responsables de la tenue de leurs événements, des informations publiées et du respect de la réglementation applicable. OuiMoove fournit uniquement les outils de billetterie."],
  ['7. Données personnelles',
    "Nous collectons les données strictement nécessaires à la fourniture du service (compte, commandes, paiements). Vos données ne sont pas vendues à des tiers. Voir notre Politique de confidentialité pour le détail de vos droits (RGPD/CCPA) et pour supprimer votre compte."],
  ['8. Contenu généré par les utilisateurs (Feed)',
    "En publiant une photo, une vidéo ou un texte sur OuiMoove (notamment dans le Feed), vous garantissez en détenir les droits ou l’autorisation nécessaire, et vous nous accordez une licence non exclusive, gratuite et mondiale pour l’héberger et l’afficher dans le cadre du service. Vous restez seul responsable du contenu que vous publiez. Il est interdit de publier un contenu illégal, diffamatoire, portant atteinte aux droits d’un tiers ou violant la propriété intellectuelle d’autrui. OuiMoove peut retirer tout contenu signalé sans préavis."],
  ['9. Signalement d’atteinte au droit d’auteur (DMCA)',
    "Si vous estimez qu’un contenu publié sur OuiMoove viole vos droits d’auteur, envoyez une notification écrite à weareaurumgroup@gmail.com incluant : (a) l’identification de l’œuvre protégée, (b) l’URL ou la description du contenu concerné, (c) vos coordonnées, (d) une déclaration de bonne foi indiquant que l’usage n’est pas autorisé, et (e) votre signature (électronique acceptée). Nous retirerons le contenu signalé après vérification et pourrons suspendre les comptes en cas de violations répétées."],
  ['10. Responsabilité',
    "OuiMoove s’efforce d’assurer un service fiable mais ne peut être tenu responsable des annulations, reports ou désagréments liés aux événements eux-mêmes, ni du contenu publié par les utilisateurs."],
  ['11. Droit applicable et arbitrage',
    "Les présentes conditions sont régies par le droit français. Tout litige né de leur interprétation ou de leur exécution sera tranché définitivement selon le Règlement d’arbitrage de la Chambre de Commerce Internationale (CCI/ICC) par un ou plusieurs arbitres nommés conformément à ce règlement. Le siège de l’arbitrage est Paris, France, et la procédure se déroule en français. Cette clause n’empêche pas un recours aux juridictions compétentes pour toute mesure provisoire ou conservatoire."],
  ['12. Contact',
    "Pour toute question relative à ces conditions, contactez-nous à ouimoovellc@gmail.com."],
]

export function TermsBody() {
  return (
    <div>
      {TERMS_SECTIONS.map(([h, p], i) => (
        <div key={i} style={{ marginBottom: 16 }}>
          <h4 style={{ fontWeight: 600, fontSize: '0.92rem', color: 'var(--text)', marginBottom: 5 }}>{h}</h4>
          <p style={{ color: 'var(--muted)', fontSize: '0.88rem', lineHeight: 1.6 }}>{p}</p>
        </div>
      ))}
    </div>
  )
}

export function TermsModal({ open, onClose }) {
  return (
    <Modal open={open} onClose={onClose} size="lg">
      <ModalHeader title="Conditions d’utilisation" subtitle="Dernière mise à jour : 2026" />
      <ModalBody>
        <TermsBody />
      </ModalBody>
    </Modal>
  )
}

/* ════════════════════════════════════════════════════════════
   Privacy Policy — GDPR (EU) + CCPA (California) rights
   ════════════════════════════════════════════════════════════ */
const PRIVACY_SECTIONS = [
  ['1. Qui sommes-nous',
    "OuiMoove est une plateforme de billetterie d’événements. Le responsable du traitement de vos données personnelles est l’exploitant d’OuiMoove, joignable à ouimoovellc@gmail.com."],
  ['2. Données que nous collectons',
    "Compte : nom, email, mot de passe (chiffré). Commandes : billets achetés, montants, moyen de paiement utilisé (nous ne stockons jamais vos identifiants bancaires ou mobile money — ceux-ci sont traités directement par notre partenaire de paiement FedaPay). Contenu que vous publiez : photos, vidéos et légendes dans le Feed. Technique : adresse IP, type d’appareil, journaux de connexion, cookies strictement nécessaires au fonctionnement du site."],
  ['3. Pourquoi nous les utilisons',
    "Fournir le service (créer votre compte, traiter vos commandes, générer vos billets), vous contacter (confirmations, notifications), assurer la sécurité et prévenir la fraude, et respecter nos obligations légales et comptables."],
  ['4. Partage des données',
    "Nous ne vendons jamais vos données personnelles. Elles sont partagées uniquement avec : notre partenaire de paiement (FedaPay) pour traiter vos transactions, l’organisateur d’un événement pour la validation de vos billets, et les autorités compétentes si la loi l’exige."],
  ['5. Conservation',
    "Vos données de compte sont conservées tant que votre compte est actif. Les données liées aux transactions (commandes, billets) sont conservées après suppression de votre compte pour satisfaire nos obligations comptables et légales, mais ne sont alors visibles qu’au niveau administratif — les organisateurs ne voient plus votre nom une fois votre compte supprimé."],
  ['6. Vos droits (RGPD — résidents de l’UE)',
    "Vous disposez d’un droit d’accès, de rectification, d’effacement, de limitation, de portabilité et d’opposition concernant vos données personnelles. Vous pouvez exercer ces droits directement via la page « Supprimer mon compte » ou en nous contactant à ouimoovellc@gmail.com. Vous pouvez également introduire une réclamation auprès de l’autorité de protection des données de votre pays."],
  ['7. Vos droits (CCPA — résidents de Californie)',
    "Vous avez le droit de savoir quelles données personnelles sont collectées, de demander leur suppression, et de refuser toute « vente » ou « partage » de vos données — ce que nous ne pratiquons pas. Vous ne serez jamais pénalisé pour l’exercice de ces droits. Contactez-nous à ouimoovellc@gmail.com pour toute demande."],
  ['8. Sécurité',
    "Nous utilisons des mesures techniques et organisationnelles raisonnables (chiffrement, contrôle d’accès) pour protéger vos données. Aucun système n’étant infaillible, nous ne pouvons garantir une sécurité absolue."],
  ['9. Transferts internationaux',
    "Nos serveurs et prestataires (hébergement, paiement) peuvent être situés hors de votre pays de résidence. Nous veillons à ce que ces transferts bénéficient de garanties appropriées."],
  ['10. Cookies',
    "Nous utilisons uniquement des cookies strictement nécessaires au fonctionnement du site (session, authentification). Aucun cookie publicitaire tiers n’est utilisé."],
  ['11. Contact',
    "Pour toute question ou demande relative à vos données personnelles : ouimoovellc@gmail.com."],
]

export function PrivacyModal({ open, onClose, onDeleteAccount }) {
  return (
    <Modal open={open} onClose={onClose} size="lg">
      <ModalHeader title="Politique de confidentialité" subtitle="RGPD (UE) & CCPA (Californie) — Dernière mise à jour : 2026" />
      <ModalBody>
        {PRIVACY_SECTIONS.map(([h, p], i) => (
          <div key={i} style={{ marginBottom: 16 }}>
            <h4 style={{ fontWeight: 600, fontSize: '0.92rem', color: 'var(--text)', marginBottom: 5 }}>{h}</h4>
            <p style={{ color: 'var(--muted)', fontSize: '0.88rem', lineHeight: 1.6 }}>{p}</p>
          </div>
        ))}
        {onDeleteAccount && (
          <div style={{ ...card, textAlign: 'center', marginTop: 16 }}>
            <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginBottom: 12 }}>
              Vous souhaitez exercer votre droit à l’effacement ?
            </p>
            <button style={{ ...primaryBtn, background: 'var(--danger)', boxShadow: 'none' }} onClick={onDeleteAccount}>
              Supprimer mon compte et mes données
            </button>
          </div>
        )}
      </ModalBody>
    </Modal>
  )
}
