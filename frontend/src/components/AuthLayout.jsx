import Logo from "../assets/images/school-logo.png";
import styles from "./AuthLayout.module.css";

export default function AuthLayout({
  children,
  title,
  subtitle,
  footer,
}) {
  return (
    <main className={styles.page}>
      <aside className={styles.brandPanel} aria-label="Holy Child Public School">
        <div className={styles.brand}>
          <div className={styles.logoFrame}>
            <img src={Logo} alt="" className={styles.logo} />
          </div>
          <div className={styles.brandName}>
            <p>Holy Child Public School</p>
            <span>School Management</span>
          </div>
        </div>

        <div className={styles.brandMessage}>
          <span className={styles.accentLine} />
          <p className={styles.brandEyebrow}>A place to learn and grow</p>
          <p className={styles.tagline}>
            A tradition of learning.
            <br />
            A future of possibility.
          </p>
          <p className={styles.brandDescription}>
            Welcome to a community where every student is known, supported, and
            inspired to reach their potential.
          </p>
        </div>
        <p className={styles.brandFooter}>Excellence, guided by care.</p>
      </aside>

      <section className={styles.contentPanel}>
        <div className={styles.card}>
          {title && <h1 className={styles.title}>{title}</h1>}
          {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
          {children}
          {footer && <div className={styles.cardFooter}>{footer}</div>}
        </div>
      </section>
    </main>
  );
}
