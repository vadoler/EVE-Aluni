import { z } from "zod";

/** The model may supply tool input only; identity, policy, and handler fields are impossible here. */
export const agentToolInputSchema = z.object({}).strict();
