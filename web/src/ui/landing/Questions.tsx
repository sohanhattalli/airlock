import { Accordion, AccordionItem } from '../primitives/Accordion';
import { Section } from './Section';

/** Common questions, in an accessible accordion. Plain answers; no advice, no promises. */
export function Questions() {
  return (
    <Section id="questions" eyebrow="Questions" title="Before you try it.">
      <Accordion type="single" collapsible className="max-w-[52rem]">
        <AccordionItem value="advice" question="Is this legal advice?">
          No. Airlock helps you understand a document and prepare questions to ask before you sign.
          It does not say whether a clause is lawful and does not tell you what to do. For advice
          about your situation, speak to a qualified lawyer.
        </AccordionItem>
        <AccordionItem value="sent" question="What exactly is sent?">
          Only the masked text: your contract with every detected name, ID number, address, email,
          phone number and account replaced by placeholders such as [PERSON_1]. Dates and amounts
          stay visible because the review needs them. Before anything goes out, Airlock refuses any
          request that still contains an original value, and the receipt shows each payload
          character for character.
        </AccordionItem>
        <AccordionItem value="missed" question="What if a name is missed?">
          You review the masked document before anything is sent, and you can mask any selection
          yourself. Airlock also asks the on-device model about capitalised phrases that might be
          names and lists the uncertain ones for you to check. Names of a single word are the
          hardest to catch, so the review step matters.
        </AccordionItem>
        <AccordionItem value="offline" question="Does it work offline?">
          Masking and the quick read run on your computer and keep working without a connection. The
          deep review and the follow-up chat need the cloud. Offline, Airlock offers a shorter lite
          review on the device instead, clearly labelled as such.
        </AccordionItem>
        <AccordionItem value="browsers" question="Which browsers does it support?">
          Chrome on a desktop or laptop that can run Gemini Nano, Chrome's built-in model, which
          Chrome downloads once. Elsewhere, Airlock masks emails, phone numbers, ID and account
          numbers, addresses and possible names by pattern, and labels that result a basic shield
          because no model has checked the names.
        </AccordionItem>
      </Accordion>
    </Section>
  );
}
