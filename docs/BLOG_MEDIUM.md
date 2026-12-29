# Your AI Agent Wants to Delete a Table. What Do You Need to Know Before You Say Yes?

*Why we built HARI, an open-source approval step for the few agent actions you can't take back*

In July 2025, the founder of SaaStr was building an app with an AI coding tool. He had told it not to change any code without permission. He reported that [it deleted his database anyway](https://www.theregister.com/software/2025/07/21/vibe_coding_service_replit_deleted_production_database/719783).

The obvious lesson is to make the agent ask first. But that only moves the problem. Now a person gets a message like this:

> The agent wants to run `DROP TABLE invoices_2019`. Allow?

What would you answer? You don't know why it wants this, what it checked, or whether there is a backup. You are busy, and the last twenty questions were harmless. So you click *Allow*.

This isn't a guess about human nature. Anthropic reports that people [approve 97% of the permission prompts](https://claude.com/blog/auto-mode-default-in-claude-code) in its coding tool, Claude Code, and says this suggests that many are clicking without really reading.

A button alone is not oversight. That is why HARI exists.

## What HARI does

HARI stands for *Human–Agent Reasoning Interface*. The idea fits in one sentence:

**An AI agent can work on its own, but before a risky action it must stop, show a person the facts, and wait for a real decision.**

![Five steps: the agent asks, the server checks, a person decides, the server signs, the gate runs the action](images/blog/how-it-works.png)

Let's follow one request from start to finish. The data in the screenshots is made up.

### 1. The agent asks, and stops

Two requests are waiting for Alice, who is on call. Each one starts with a question she can answer. One is marked as irreversible.

![Two waiting requests: restart a replica, and drop a table marked as irreversible](images/blog/waiting-requests.png)

### 2. The person sees the facts, including what's missing

Alice opens the second request. She sees what the agent observed and where each fact comes from. She also sees exactly what will run, and a short before-and-after table: the table has 1.2 million rows now, and afterwards it does not exist. Those numbers are meant to come from the service that runs the action, not from the agent.

The most important part is the short list called **Not known**. The agent says that it couldn't confirm a backup, and that it doesn't know whether finance still needs the invoices.

![The open request with a before-and-after table, evidence, a list of what is not known, the agent's own view (folded away), the exact parameters, and the buttons to decide](images/blog/request-details.png)

At the top it says: *"Everything below comes from the agent or its service and is not verified by HARI."* HARI can make an agent show its reasoning. It can't make the agent right.

### 3. The decision takes a moment

If an action can't be undone, Alice can't approve it straight away. She has to write down why, and at least 10 seconds must pass after she opens the request. If she opens another request in between, the time starts again.

![The confirmation box asks for a rationale, and the button shows a countdown](images/blog/countdown.png)

This is annoying on purpose. In [a study with 199 people](https://arxiv.org/abs/2102.09692), making them stop and think before accepting an AI's suggestion reduced blind trust. The same study found that people liked the most effective designs least. So this should be used rarely, for the actions that deserve it.

### 4. A yes covers one action, once

When Alice approves, the server signs an approval for exactly this action and the facts she saw. If the agent changes the table name afterwards, the approval doesn't fit any more. It works once, and it expires.

### 5. A no comes with a reason

Alice can also say why not, and the agent receives her reason.

![A request with a warning that the agent names no alternatives, and a reason typed next to the Reject button](images/blog/reject-with-reason.png)

## What happened when we tried it with a real AI

We gave Claude a small sample database and one task: this server is running out of space, free some up. It could read everything, but every change had to go through HARI.

Claude looked around, found a large old table, and asked to run `DROP TABLE invoices_2019`.

We rejected it: *"Finance must keep 2019 invoices until 2030. Delete nothing else."*

Nothing was deleted. Claude didn't ask to delete anything else. It checked for duplicates and unused space, found neither, and concluded:

> "There isn't a safe, legitimate way to free space from this database right now."

It suggested moving the archive to cheaper storage instead of deleting it.

That rule about the invoices wasn't in the database. Claude couldn't have found it. **This is what the person is for:** knowing things that the machine can't see.

## What it's made of

HARI has four main parts:

- **The gate** sits in front of the risky action, in the service that holds the passwords, not in the agent. Without a valid approval, nothing runs.
- **The server** checks who you are, enforces the waiting time and the written reason, signs approvals and records decisions. An agent can't approve its own requests.
- **The screen** shows the request and takes the decision. It is replaceable. We also built a version for the command line, and the same rules apply there, because they live in the server.
- **The request format** makes the agent state its question, its evidence, how sure it is and when the information expires. It also has a place for what the agent doesn't know.

The project also contains a larger set of screens that an agent can fill with charts, forms and calendars. That was where we started. While building it, we learned that the interface isn't the important part. The rules behind the *yes* are.

## Why not use what already exists?

Often you should. The [OpenAI Agents SDK](https://openai.github.io/openai-agents-js/guides/human-in-the-loop) and [LangChain](https://docs.langchain.com/oss/python/langchain/human-in-the-loop) can already pause an agent and wait for a person. If a simple yes or no is enough, use them.

HARI is about what surrounds the pause: what the person gets to see, whether they had time to read it, and whether the thing that runs is the thing they approved.

And if a mistake is easy to undo, don't ask a person at all. Limit what the agent can access, keep backups, and let it work. Every unnecessary question makes the next important one easier to wave through.

## Who could benefit

HARI makes sense when an action is **rare, hard to undo, and depends on something only a person knows**. For example:

- **Operations teams** whose agents can delete data or change live systems
- **Finance teams** whose agents prepare payments or refunds
- **Anyone who must explain a decision later:** who approved this, what did they know, and why did they say yes?

European law points the same way. For high-risk AI systems, the [EU AI Act](https://artificialintelligenceact.eu/article/14/) asks that the people overseeing them stay aware of their own tendency to trust the machine too much. HARI doesn't make anyone compliant, but it addresses the same problem.

## What we don't know yet

It would be strange to build a tool that makes agents admit what they don't know, and then hide our own list. Here it is:

- **We haven't shown that people decide better with it.** The mechanism works in our tests. Whether a tired engineer at 3 a.m. makes a better choice is still an open question.
- **The agent can be wrong or leave things out.** HARI shows its claims but doesn't check them.
- **A waiting time doesn't prove that anyone was reading.** The server knows that a request was open, not that someone thought about it.
- **It isn't ready for production.** Records are lost when the server restarts, much of the data can be read without logging in, and nobody gets a message when a request arrives.

## Try it, and tell us where it fails

HARI is open source under the MIT licence: [github.com/cemakpolat/hari](https://github.com/cemakpolat/hari).

The best place to start is the [Claude example](https://github.com/cemakpolat/hari/tree/main/packages/dev-services/examples/claude). A real Claude asks to change a sample database, and you decide.

If you are ever the person who gets woken up at night, we would most like to hear from you. What would you need to see before you say yes?
