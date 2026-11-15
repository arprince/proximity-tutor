/** A failure the learner should see, with the HTTP status the server sends it under. */
export class TutorError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}
