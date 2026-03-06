import { InvalidDomainError } from "../errors/InvalidDomainError";

export interface ChatMessageProps {
    id: string;
    roomId: string;
    userId: string;
    content: string;
    timestamp: Date;
}

export interface CreateChatMessageProps {
    roomId: string;
    userId: string;
    content: string;
}

export class ChatMessage {
    private props: ChatMessageProps;

    constructor(props: ChatMessageProps) {
        this.props = props;
    }

    static create(props: CreateChatMessageProps): ChatMessage {
        const sanitizedContent = props.content.trim().replace(/\s+/g, ' ');

        if (sanitizedContent.length === 0) {
            throw new InvalidDomainError("Chat message cannot be empty");
        }

        if (sanitizedContent.length > 255) {
            throw new InvalidDomainError("Chat message cannot exceed 255 characters");
        }

        return new ChatMessage({
            id: crypto.randomUUID(),
            roomId: props.roomId,
            userId: props.userId,
            content: sanitizedContent,
            timestamp: new Date(),
        });
    }

    get id() { return this.props.id; }
    get roomId() { return this.props.roomId; }
    get userId() { return this.props.userId; }
    get content() { return this.props.content; }
    get timestamp() { return this.props.timestamp; }
}
