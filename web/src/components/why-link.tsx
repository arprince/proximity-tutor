import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function WhyLink() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="link">Why won't it just tell me the answer?</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="gap-3 rounded-lg bg-surface sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="text-left text-xl font-bold">Why won't it just tell me the answer?</DialogTitle>
          <DialogDescription className="sr-only">How the tutor teaches, and why.</DialogDescription>
        </DialogHeader>
        <p>In a study of about 1,000 high school students, those who practiced with an AI that handed out answers did better on practice problems, then scored 17% worse than other students on later exams taken without it (Bastani et al., 2025).</p>
        <p>This tutor asks for your attempt first and gives hints one step at a time, each aimed at the piece you're missing. It shows the full solution only when you ask for it after the last hint.</p>
        <p>When a mistake comes before a right answer, or you see the solution, you explain why the method works in your own words. A right answer on the first try needs no explanation. Passing a Transfer Check asks what carried over to the new problem. If you mark an answer Certain and it's wrong, the tutor says so, because that feeling is the one worth checking.</p>
        <p>XP comes from correct answers (more on the first try and without hints), passing Transfer Checks (no hints, so they earn the most), reaching the goal you pick, and your explanations and reflections. An explanation or reflection earns a little for a real try and more for each part it gets right, like saying why the method works. A wrong answer never costs anything, and hints are free: they still move your skills forward a little.</p>
        <DialogFooter className="justify-start sm:justify-start">
          <DialogClose asChild>
            <Button>Got it</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
