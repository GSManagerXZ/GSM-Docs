import type {ReactNode} from 'react';
import Link from '@docusaurus/Link';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import Layout from '@theme/Layout';
import HomepageFeatures from '@site/src/components/HomepageFeatures';
import Heading from '@theme/Heading';

import styles from './index.module.css';

function HomepageHeader() {
  const {siteConfig} = useDocusaurusContext();
  return (
    <header className={styles.heroBanner}>
      <div className="container">
        <Heading as="h1" className={styles.heroTitle}>
          {siteConfig.title}
        </Heading>
        <p className={styles.heroSubtitle}>
          以节点为单位管理游戏服务器：一个面板连接多个 Agent，
          面板负责用户授权与调度，节点负责执行，覆盖部署、运行、文件与审计。
        </p>
        <div className={styles.buttons}>
          <Link
            className={styles.heroButtonPrimary}
            to="/docs/deploy/">
            部署及使用
          </Link>
          <Link
            className={styles.heroButtonSecondary}
            to="/docs/wiki/">
            游戏百科
          </Link>
        </div>
      </div>
    </header>
  );
}

function TechStack() {
  const techs = [
    {label: 'Go + Gin', desc: '面板后端'},
    {label: 'SQLite', desc: '面板数据'},
    {label: 'React + Semi Design', desc: '面板前端'},
    {label: 'Module Federation', desc: '前端插件'},
    {label: 'Rust', desc: '节点 Agent'},
    {label: 'gRPC + Protobuf', desc: '面板与节点通信'},
    {label: 'Docker', desc: '游戏容器'},
  ];

  return (
    <section className={styles.techStack}>
      <div className="container">
        <div className={styles.techStackInner}>
          {techs.map((t, i) => (
            <div key={i} className={styles.techItem}>
              <span className={styles.techDot} />
              <span><strong>{t.label}</strong> {t.desc}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function CtaSection() {
  return (
    <section className={styles.ctaSection}>
      <div className="container">
        <Heading as="h2" className={styles.ctaTitle}>
          开始部署 GSManager
        </Heading>
        <p className={styles.ctaDesc}>
          使用统一安装入口，几步即可部署面板并接入节点。
        </p>
        <div className={styles.buttons}>
          <Link
            className={styles.heroButtonPrimary}
            to="/docs/deploy/">
            阅读部署文档
          </Link>
        </div>
      </div>
    </section>
  );
}

export default function Home(): ReactNode {
  const {siteConfig} = useDocusaurusContext();
  return (
    <Layout
      title={siteConfig.title}
      description={siteConfig.tagline}>
      <HomepageHeader />
      <main>
        <HomepageFeatures />
        <TechStack />
        <CtaSection />
      </main>
    </Layout>
  );
}
