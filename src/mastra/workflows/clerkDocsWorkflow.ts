import { createStep, createWorkflow } from "../inngest";
import { z } from "zod";
import { codebaseAssistant } from "../agents/codebaseAssistant";
import { getClient } from "../../triggers/slackTriggers";

/**
 * Clerk Docs Codebase Chatbot Workflow
 *
 * This workflow handles Slack messages and uses the codebase assistant agent
 * to answer questions about the Clerk documentation repository.
 *
 * Architecture:
 * - Step 1: Use the agent to process the user's question
 * - Step 2: Send the agent's response back to Slack
 */

/**
 * Step 1: Use Agent to Answer Question
 * Calls the codebase assistant agent with the user's message
 */
const useAgentStep = createStep({
  id: "use-agent",
  description: "Uses the codebase assistant agent to answer the question",
  inputSchema: z.object({
    message: z.string().describe("The user's question about the codebase"),
    threadId: z.string().describe("Unique thread ID for conversation memory"),
    channel: z.string().describe("Slack channel ID"),
    threadTs: z.string().describe("Slack thread timestamp"),
  }),
  outputSchema: z.object({
    response: z.string().describe("The agent's response"),
    channel: z.string().describe("Slack channel ID"),
    threadTs: z.string().describe("Slack thread timestamp"),
  }),
  execute: async ({ inputData, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🤖 [useAgentStep] Starting agent execution", {
      messageLength: inputData.message.length,
      threadId: inputData.threadId,
    });

    const { text } = await codebaseAssistant.generate(
      [{ role: "user", content: inputData.message }],
      {
        resourceId: "slack-bot",
        threadId: inputData.threadId,
        maxSteps: 5,
      },
    );

    logger?.info("✅ [useAgentStep] Agent response generated", {
      responseLength: text.length,
    });

    return {
      response: text,
      channel: inputData.channel,
      threadTs: inputData.threadTs,
    };
  },
});

/**
 * Step 2: Send Reply to Slack
 * Sends the agent's response back to the Slack channel/thread
 */
const sendSlackReplyStep = createStep({
  id: "send-slack-reply",
  description: "Sends the agent's response back to Slack",
  inputSchema: z.object({
    response: z.string().describe("The agent's response to send"),
    channel: z.string().describe("Slack channel ID"),
    threadTs: z.string().describe("Slack thread timestamp"),
  }),
  outputSchema: z.object({
    sent: z.boolean().describe("Whether the message was sent successfully"),
    messageTs: z.string().optional().describe("Timestamp of sent message"),
  }),
  execute: async ({ inputData, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("💬 [sendSlackReplyStep] Sending Slack reply", {
      channel: inputData.channel,
      threadTs: inputData.threadTs,
      responseLength: inputData.response.length,
    });

    const { slack } = await getClient();

    const result = await slack.chat.postMessage({
      channel: inputData.channel,
      text: inputData.response,
      thread_ts: inputData.threadTs,
    });

    logger?.info("✅ [sendSlackReplyStep] Reply sent successfully", {
      messageTs: result.ts,
    });

    return {
      sent: true,
      messageTs: result.ts,
    };
  },
});

/**
 * Clerk Docs Codebase Workflow
 * Orchestrates the agent and Slack response
 */
export const clerkDocsWorkflow = createWorkflow({
  id: "clerk-docs-workflow",
  description:
    "Answers questions about the Clerk documentation codebase using GitHub integration",
  inputSchema: z.object({
    message: z.string().describe("The user's question"),
    threadId: z.string().describe("Unique thread ID for conversation memory"),
    channel: z.string().describe("Slack channel ID"),
    threadTs: z.string().describe("Slack thread timestamp"),
  }),
  outputSchema: z.object({
    sent: z.boolean(),
    messageTs: z.string().optional(),
  }),
})
  .then(useAgentStep)
  .then(sendSlackReplyStep)
  .commit();
