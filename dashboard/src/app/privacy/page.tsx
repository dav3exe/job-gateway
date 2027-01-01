import type { Metadata } from 'next';
import { ReadingPage } from '@/components/reading-page';
import { CONTACT_EMAIL, CONTACT_X, CONTACT_X_URL } from '@/lib/contact';

export const metadata: Metadata = { title: 'Privacy policy · Job Gateway' };

const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

/** What the desktop app and the website keep, who else handles it, and how to reach the person who runs Job Gateway. */
export default function PrivacyPage() {
  return (
    <ReadingPage title="Privacy policy" intro="Last updated 24 December 2026." current="/privacy">
      <h2>The short version</h2>
      <ul>
        <li>
          <strong>Your chats and emails stay on your computer.</strong> The Job Gateway desktop app reads the WhatsApp groups, Telegram chats and job alert emails you choose,
          and keeps everything it reads on your computer. None of it is sent to us.
        </li>
        <li>
          <strong>The website keeps what it needs to work from any device:</strong> your sign-in, the job websites you add, and the jobs, drafts and application forms from
          those websites.
        </li>
        <li>
          <strong>We do not sell your data, show ads or use tracking cookies.</strong>
        </li>
      </ul>

      <h2>Who runs Job Gateway</h2>
      <p>
        Job Gateway is run by Dav3, an independent developer. Questions about this policy or your data go to {mail}. You can also reach Dav3 on X at{' '}
        <a href={CONTACT_X_URL}>{CONTACT_X}</a>, but please send requests about your data by email, so there is a record of them.
      </p>

      <h2>What stays on your computer</h2>
      <p>The desktop app (the &ldquo;gateway&rdquo;) keeps these in your computer&rsquo;s app data folder, and never sends them to us:</p>
      <ul>
        <li>messages, voice notes, pictures and files from the chats you watch, and their transcripts. The chats where you message yourself (on WhatsApp, and Saved Messages on Telegram) are always watched;</li>
        <li>job alert emails, and the inboxes you add with what is needed to sign in to them;</li>
        <li>if you turn on &ldquo;Check for replies to my applications&rdquo;, the emails it finds from companies you applied to (see below);</li>
        <li>your WhatsApp and Telegram sign-ins;</li>
        <li>your profile, your CV and other documents, and the notes on how you like things done (see below);</li>
        <li>the jobs and leads found in your chats and emails, and the drafts your agent writes for them.</li>
      </ul>
      <p>The app contacts our website only to:</p>
      <ul>
        <li>renew the link between your computer and your account;</li>
        <li>fetch short notices from the Job Gateway team for your agent;</li>
        <li>
          send three numbers for your daily summary email, while you have that email on: how many new jobs the app found, how many drafts wait for your approval and how many applications went out since the
          last one. It never sends which jobs, or anything from your chats and emails. Turning the email off on the Agent page stops this and deletes the numbers;
        </li>
        <li>keep the website jobs in step with your phone, if you link the app to your account (see below).</li>
      </ul>
      <p>It also checks GitHub for new versions of the app and downloads the speech and search models it needs.</p>

      <h2>Your profile and how you like things done</h2>
      <p>
        Your profile has the details needed for job applications: your contact details, work history, education, skills, certificates, languages, and your CV and other documents.
        &ldquo;How you like things done&rdquo; is a list of preferences you gave one of your AI agents, so the others know them too.
      </p>
      <ul>
        <li>The app keeps both on your computer, not in your account on our website.</li>
        <li>
          The AI agents you connect can read and change both. What an agent reads goes to the company that runs it, under that company&rsquo;s own privacy policy.
        </li>
        <li>
          Your agent uses your details to fill in applications and write to employers for you, so those employers receive them. When it fills in a form on a job website, a copy of
          that form may be kept in your account, as described under &ldquo;What the website stores&rdquo;.
        </li>
        <li>
          When an agent changes something, the app keeps what was there before, what you said and which agent did it, so you can undo the change. This record can stay on your computer
          until you choose &ldquo;Delete all data&rdquo; in the app, which also deletes your profile, your documents and the notes.
        </li>
      </ul>

      <h2>If you let the app check for replies to your applications</h2>
      <p>This is off for every inbox until you turn it on for that inbox on the Sources page. You can turn it off there at any time.</p>
      <ul>
        <li>
          Your email provider searches the inbox and its spam folder for emails from the companies you applied to in the last 120 days, and emails that name them. The app downloads only the emails that
          match. It leaves them unread, and never sends, moves or deletes anything.
        </li>
        <li>
          Unless you turn off &ldquo;Also show replies that don&rsquo;t name the company&rdquo;, the app also downloads other emails from hiring services (the services companies send their answers through) to see
          whether they read like an answer to an application. Some may be about jobs you applied to without Job Gateway. You or your AI agent then choose which job each one is about.
        </li>
        <li>
          If you use an AI agent, it reads the emails that may be replies: the sender, subject, date and text. That means they go to the company that runs your AI agent, under its own
          privacy policy. Your agent never gets your email password or access to the inbox. The app holds back sign-in codes and password emails when it recognises them.
        </li>
        <li>
          When an email is an answer, the app keeps its sender, subject and date with the job, on your computer. It deletes the text once you or your agent have
          said what the email means, or after 30 days. If you choose which job an email is about, or say that it only confirms your application, the app also keeps the sender&rsquo;s name or address with that job, to recognise the next one. For any other email, it keeps no sender, subject or text. It keeps only a code, the date it arrived, where it was in your inbox and whether it was about an application, so the same email isn&rsquo;t shown twice.
        </li>
        <li>We never receive any of these emails.</li>
      </ul>

      <h2>What the website stores</h2>
      <p>When you sign up, the website stores the following, in a database run for us by Neon:</p>
      <ul>
        <li>
          <strong>Your account:</strong> the email address of your Google account and Google&rsquo;s id for it. Google shares only your email address with us: no name, no
          photo, no contacts. We never see your Google password.
        </li>
        <li>
          <strong>Computers you connect:</strong> a name for each computer and when it was last connected.
        </li>
        <li>
          <strong>Job websites you add:</strong> their addresses, what to search for, your instructions for your agent, and whether it may send messages without asking you.
        </li>
        <li>
          <strong>Jobs and leads from job websites:</strong> the page address, the text of the post, any contact in it, the status you or your agent set, your notes, and the
          drafts your agent writes (who it goes to, the subject and the text), with when you approved and sent them.
        </li>
        <li>
          <strong>How your applications went:</strong> for jobs from job websites, the answer you got (a reply, an interview, an offer or a no), its date, and a history of the job
          with who recorded each step. If the answer came from an email, we don&rsquo;t store who sent it or what it says.
        </li>
        <li>
          <strong>Application forms:</strong> when your agent fills in a form on a job website, what it typed (each field&rsquo;s label and value) and a screenshot of the
          page, before and after it submits, so you can see the form before you approve it. Screenshots are kept by Vercel and deleted 30 days after the
          application is sent, or 60 days after they arrive if it never is.
        </li>
        <li>
          <strong>Your agent key,</strong> if you make one, stored so it cannot be read back.
        </li>
        <li>
          <strong>Notification settings:</strong> which emails you want, and for each browser you allow, what is needed to send it notifications. We also email you once when you sign up, to help you start.
        </li>
        <li>
          <strong>Skills you suggest:</strong> the name, link and reason you give. The Job Gateway team sees your email address next to each suggestion.
        </li>
      </ul>

      <h2>Cookies and your browser</h2>
      <ul>
        <li>One cookie keeps you signed in.</li>
        <li>When you connect a browser to the desktop app, that connection stays between the two. It is never sent to us.</li>
        <li>We count visits with Vercel Web Analytics, which uses no cookies. Only the page visited is sent.</li>
        <li>There are no advertising or tracking cookies.</li>
      </ul>

      <h2>Who else handles your data</h2>
      <p>We use these services to run Job Gateway. Each handles only what its job needs:</p>
      <ul>
        <li>
          <strong>Vercel:</strong> hosts the website, keeps the screenshots, and counts visits.
        </li>
        <li>
          <strong>Neon:</strong> runs the database.
        </li>
        <li>
          <strong>Google:</strong> lets you sign in.
        </li>
        <li>
          <strong>Brevo:</strong> sends our emails, so it receives your email address and the email&rsquo;s content.
        </li>
        <li>
          <strong>Your browser&rsquo;s push service</strong> (for example Google, Apple, Mozilla or Microsoft): delivers notifications. What we send is encrypted, so it
          cannot read them.
        </li>
      </ul>
      <p>Your AI agent is yours, not ours. What it reads through Job Gateway goes to whichever AI provider you use, under your agreement with them.</p>

      <h2>Emails we send</h2>
      <ul>
        <li>An email when a draft is waiting for your approval, a daily summary, and news about new versions. All three are on when you sign up.</li>
        <li>
          Turn any of them off on the <strong>Agent</strong> page, or with the link at the bottom of each email.
        </li>
      </ul>

      <h2>How long we keep it</h2>
      <ul>
        <li>Your data is kept while your account exists, except screenshots, which are deleted as described above.</li>
        <li>
          To remove the website jobs copy from your account, use the <strong>Gateway</strong> page. Nothing on your computer is deleted.
        </li>
        <li>
          To delete your account and everything the website keeps for you, choose <strong>Delete my account</strong> at the bottom of the <strong>Gateway</strong> page. It is deleted
          straight away. If you can&rsquo;t sign in, email {mail} and we delete it within 30 days.
        </li>
      </ul>

      <h2>Your choices</h2>
      <p>You can delete your account yourself, as described above. To see, correct or download the data we hold about you, email {mail}.</p>

      <h2>Keeping it safe</h2>
      <p>
        The website only works over HTTPS, and each account&rsquo;s data is kept apart from every other account&rsquo;s.
      </p>

      <h2>Children</h2>
      <p>Job Gateway is for people looking for work and is not meant for anyone under 16.</p>

      <h2>Changes to this policy</h2>
      <p>When we change this policy, we update the date at the top. If a change affects what we store or who handles it, we email you first.</p>
    </ReadingPage>
  );
}
