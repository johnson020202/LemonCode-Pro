import { Event, Emitter, IDisposable, DisposableStore, CancellationToken, EventMultiplexer } from "./foundation.js";
import { BufferReader, BufferWriter, serialize, deserialize } from "./serialization.js";
import { IMessagePassingProtocol } from "./protocol.js";
import { IChannel, IServerChannel, IChannelServer, IChannelClient, ChannelServer, ChannelClient, getDelayedChannel } from "./channels.js";
export interface ClientConnectionEvent { protocol: IMessagePassingProtocol; readonly onDidClientDisconnect: Event<void>; }
export interface Client<TContext> { readonly ctx: TContext; }
interface Connection<TContext> extends Client<TContext> {
    readonly channelServer: ChannelServer<TContext>;
    readonly channelClient: ChannelClient;
}
export interface IConnectionHub<TContext> {
    readonly connections: Connection<TContext>[];
    readonly onDidAddConnection: Event<Connection<TContext>>;
    readonly onDidRemoveConnection: Event<Connection<TContext>>;
}
export interface IClientRouter<TContext = string> {
    routeCall(hub: IConnectionHub<TContext>, command: string, arg?: any, cancellationToken?: CancellationToken): Promise<Client<TContext>>;
    routeEvent(hub: IConnectionHub<TContext>, event: string, arg?: any): Promise<Client<TContext>>;
}
export class IPCServer<TContext = string> implements IChannelServer<TContext>, IConnectionHub<TContext>, IDisposable {
    private channels = new Map<string, IServerChannel<TContext>>();
    private _connections = new Set<Connection<TContext>>();
    private readonly _onDidAddConnection = new Emitter<Connection<TContext>>();
    readonly onDidAddConnection = this._onDidAddConnection.event;
    private readonly _onDidRemoveConnection = new Emitter<Connection<TContext>>();
    readonly onDidRemoveConnection = this._onDidRemoveConnection.event;
    private readonly disposables = new DisposableStore();
    get connections(): Connection<TContext>[] {
        return [...this._connections];
    }
    constructor(onDidClientConnect: Event<ClientConnectionEvent>) {
        this.disposables.add(onDidClientConnect(({ protocol, onDidClientDisconnect }) => {
            const onFirstMessage = Event.once(protocol.onMessage);
            this.disposables.add(onFirstMessage((msg) => {
                const reader = new BufferReader(msg);
                const ctx = deserialize(reader) as TContext;
                const channelServer = new ChannelServer(protocol, ctx);
                const channelClient = new ChannelClient(protocol);
                this.channels.forEach((channel, name) => channelServer.registerChannel(name, channel));
                const connection: Connection<TContext> = { channelServer, channelClient, ctx };
                this._connections.add(connection);
                this._onDidAddConnection.fire(connection);
                this.disposables.add(onDidClientDisconnect(() => {
                    channelServer.dispose();
                    channelClient.dispose();
                    this._connections.delete(connection);
                    this._onDidRemoveConnection.fire(connection);
                }));
            }));
        }));
    }
    getChannel<T extends IChannel>(channelName: string, routerOrFilter: IClientRouter<TContext> | ((client: Client<TContext>) => boolean)): T {
        const isFilter = typeof routerOrFilter === "function";
        return {
            call: (command: string, arg?: any, cancellationToken?: CancellationToken): Promise<any> => {
                let connectionPromise: Promise<Client<TContext>>;
                if (isFilter) {
                    const match = this.connections.find(routerOrFilter as (c: Client<TContext>) => boolean);
                    connectionPromise = match
                        ? Promise.resolve(match)
                        : Event.toPromise(Event.filter(this.onDidAddConnection, routerOrFilter as (c: Client<TContext>) => boolean));
                }
                else {
                    connectionPromise = (routerOrFilter as IClientRouter<TContext>).routeCall(this, command, arg, cancellationToken);
                }
                const channelPromise = connectionPromise.then((c) => (c as Connection<TContext>).channelClient.getChannel(channelName));
                return getDelayedChannel(channelPromise).call(command, arg, cancellationToken);
            },
            listen: (event: string, arg?: any): Event<any> => {
                if (isFilter) {
                    return this.getMulticastEvent(channelName, routerOrFilter as (c: Client<TContext>) => boolean, event, arg);
                }
                const channelPromise = (routerOrFilter as IClientRouter<TContext>)
                    .routeEvent(this, event, arg)
                    .then((c) => (c as Connection<TContext>).channelClient.getChannel(channelName));
                return getDelayedChannel(channelPromise).listen(event, arg);
            },
        } as T;
    }
    private getMulticastEvent<T>(channelName: string, filter: (c: Client<TContext>) => boolean, eventName: string, arg: any): Event<T> {
        let disposables: DisposableStore | undefined;
        const emitter = new Emitter<T>({
            onWillAddFirstListener: () => {
                disposables = new DisposableStore();
                const multiplexer = new EventMultiplexer<T>();
                const onAdd = (connection: Connection<TContext>) => {
                    const channel = connection.channelClient.getChannel(channelName);
                    const event = channel.listen<T>(eventName, arg);
                    multiplexer.add(event);
                };
                this.connections.filter(filter).forEach(onAdd);
                disposables.add(Event.filter(this.onDidAddConnection, filter)(onAdd));
                disposables.add(multiplexer.event((e) => emitter.fire(e)));
                disposables.add(multiplexer);
            },
            onDidRemoveLastListener: () => {
                disposables?.dispose();
                disposables = undefined;
            },
        });
        return emitter.event;
    }
    registerChannel(channelName: string, channel: IServerChannel<TContext>): void {
        this.channels.set(channelName, channel);
        for (const connection of this._connections) {
            connection.channelServer.registerChannel(channelName, channel);
        }
    }
    dispose(): void {
        this.disposables.dispose();
        for (const connection of this._connections) {
            connection.channelClient.dispose();
            connection.channelServer.dispose();
        }
        this._connections.clear();
        this.channels.clear();
        this._onDidAddConnection.dispose();
        this._onDidRemoveConnection.dispose();
    }
}
export class IPCClient<TContext = string> implements IChannelClient, IChannelServer<TContext>, IDisposable {
    private channelClient: ChannelClient;
    private channelServer: ChannelServer<TContext>;
    constructor(protocol: IMessagePassingProtocol, ctx: TContext) {
        const writer = new BufferWriter();
        serialize(writer, ctx);
        protocol.send(writer.buffer);
        this.channelClient = new ChannelClient(protocol);
        this.channelServer = new ChannelServer(protocol, ctx);
    }
    getChannel<T extends IChannel>(channelName: string): T {
        return this.channelClient.getChannel(channelName);
    }
    registerChannel(channelName: string, channel: IServerChannel<TContext>): void {
        this.channelServer.registerChannel(channelName, channel);
    }
    dispose(): void {
        this.channelClient.dispose();
        this.channelServer.dispose();
    }
}
export class StaticRouter<TContext = string> implements IClientRouter<TContext> {
    constructor(private fn: (ctx: TContext) => boolean | Promise<boolean>) { }
    async routeCall(hub: IConnectionHub<TContext>): Promise<Client<TContext>> {
        return this.route(hub);
    }
    async routeEvent(hub: IConnectionHub<TContext>): Promise<Client<TContext>> {
        return this.route(hub);
    }
    private async route(hub: IConnectionHub<TContext>): Promise<Client<TContext>> {
        for (const connection of hub.connections) {
            if (await Promise.resolve(this.fn(connection.ctx))) {
                return connection;
            }
        }
        await Event.toPromise(hub.onDidAddConnection);
        return this.route(hub);
    }
}
