import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { getClient } from "../../triggers/slackTriggers";

/**
 * Slack Message Reply Tool
 * Sends a reply to a Slack thread
 */
export const sendSlackReplyTool = createTool({
  id: "send-slack-reply",
  description: "Sends a reply message to a Slack thread or channel",
  inputSchema: z.object({
    channel: z.string().describe("The Slack channel ID to send the message to"),
    text: z.string().describe("The message text to send"),
    threadTs: z
      .string()
      .optional()
      .describe(
        "The timestamp of the parent message to reply to (for threading)",
      ),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    messageTs: z.string().optional(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("💬 [sendSlackReplyTool] Sending Slack reply", {
      channel: context.channel,
      threadTs: context.threadTs,
      textLength: context.text.length,
    });

    try {
      const { slack } = await getClient();

      logger?.info("💬 [sendSlackReplyTool] Posting message to Slack...");

      const response = await slack.chat.postMessage({
        channel: context.channel,
        text: context.text,
        thread_ts: context.threadTs,
      });

      logger?.info("✅ [sendSlackReplyTool] Message sent successfully", {
        messageTs: response.ts,
      });

      return {
        success: true,
        messageTs: response.ts,
      };
    } catch (error) {
      logger?.error("❌ [sendSlackReplyTool] Error sending Slack message", {
        error: String(error),
      });
      throw error;
    }
  },
});
