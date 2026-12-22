import 'dotenv/config'
import { Server } from "socket.io"
import { createServer } from 'http'
import { EVENTS as E} from "./events.mjs"
import { Player } from "./models.mjs"
import { v4 as uuidv4 } from 'uuid';
import { emitAllPlayersUpdate } from "./helper.mjs"
import { initializeApp, cert } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { Storage } from "@google-cloud/storage"
import { logger } from "./logger.mjs";
import fetch from 'node-fetch';

const AFK_TIMEOUT_MILLIS = 10800000 // 3 hr
// const AFK_TIMEOUT_MILLIS = 10000 // 10 sec (for testing purposes)
const COFFEE_SERVER_PORT = 4001
const COFFEE_TIMER = 300000 // 5 minutes
const COFFEE_DONE = 10800000 // 3 hours

let LAST_INTERACTED_TIME = Date.now()

const httpServer = createServer((req, res) => {
    console.log("Mmm, coffee")
    res.end("Mmm, coffee")
})

httpServer.listen(COFFEE_SERVER_PORT, () => {
    console.log(`HTTP Server running at http://localhost:${COFFEE_SERVER_PORT}/`);
    let coffeeTimer = COFFEE_TIMER
    const coffeeInterval = setInterval(async () => {
        console.log("Grabbing coffee...")
        await fetch(`${process.env.COFFEE_SERVER}`)
        if ((Date.now() - LAST_INTERACTED_TIME) > COFFEE_DONE) {
            clearInterval(coffeeInterval)
            console.log("coffee's done, cleared interval")
        }
        coffeeTimer = Math.round(COFFEE_TIMER + (Math.random() * 240000 - 120000)) // +- 2 minutes
    }, coffeeTimer)
});

const io = new Server(4000, {
    cors: {
        origin: ["http://localhost:3000", "http://192.168.1.169:3000", "http://192.168.1.161:3000", "http://192.168.1.155:3000", "http://192.168.1.176:3000", "https://franksmith22.github.io"]
    }
})

const rooms = {}

// google db and cloud storage setup
const serviceAccount = process.env.GOOGLE_APPLICATION_CREDENTIALS
const RULES_COLLECTION_NAME = "house-rules"
const CUSTOM_CARDS_COLLECTION_NAME = "custom-cards"
const STORAGE_PROJECT_ID = "munchkin-companion-server"
const STORAGE_BUCKET = `${STORAGE_PROJECT_ID}.firebasestorage.app`
initializeApp({
    credential: cert(serviceAccount)
})

const DB = getFirestore()
const storage = new Storage({
    projectId: STORAGE_PROJECT_ID,
    keyFilename: serviceAccount
});

async function getRulesToClient(socketObj, roomId) {
    try {
        let query = DB.collection(RULES_COLLECTION_NAME)
        if (!roomId.match(/swift\d*/)) {
            query = query.where("isSwift", "==", false)
        }
        let snapshot = await query.get()
        let allRules = []
        snapshot.forEach((doc) => {
            allRules.push({id: doc.id, data: doc.data()})
        })
        socketObj.emit(E.GET_RULES, JSON.stringify(allRules))
        return ""
    }
    catch (error) {
        const errMsg = `There was a problem getting the rules: ${error}`
        console.error(errMsg)
        return errMsg
    }
}

async function getCardsToClient(socketObj) {
    try {
        const snapshot = await DB.collection(CUSTOM_CARDS_COLLECTION_NAME).get()
        let allCards = []
        snapshot.forEach(doc => {
            allCards.push({id: doc.id, data: doc.data()})
        })
        socketObj.emit(E.GET_CARDS, JSON.stringify(allCards))
    }
    catch (error) {
        const errMsg = `There was a problem getting the cards: ${error}`
        console.error(errMsg)
    }
}

io.on(E.CONNECTION, socket => {
    console.log('client connected: ' + socket.id)
    let playerRoomId
    let playerObj
    let connId = uuidv4()

    let intervalId = setInterval(()=>{
        if (playerObj) {
            if (Date.now() - playerObj.lastInteractedTime >= AFK_TIMEOUT_MILLIS) {
                console.log("It has been too long since the player interacted")
                if (rooms[playerRoomId] != null){
                    delete rooms[playerRoomId][connId]
                }
                socket.to(playerRoomId).emit(E.PARTY_UPDATE, {"allPlayers": JSON.stringify(rooms[playerRoomId])})
                socket.leave(playerRoomId)
                playerRoomId = null
                playerObj = null
                socket.emit(E.DISCONNECT_ROOM)
                clearInterval(intervalId)
            }
        }
    }, 5000)
    // Connected as PLAYER
    socket.on(E.PLAYER_CONNECT, ({playerName, selectedPicture, roomId}) => {
        playerRoomId = roomId
        playerObj = new Player(connId, playerName, selectedPicture)
        socket.join(playerRoomId)
        if (! (playerRoomId in rooms)) {
            rooms[playerRoomId] = {}
        }
        rooms[playerRoomId][connId] = playerObj
        console.log(`${playerName} has joined room: ${playerRoomId}`)
        socket.emit(E.PLAYER_CONNECT, {"playerObj": JSON.stringify(playerObj), "roomId": playerRoomId})
        emitAllPlayersUpdate(io, rooms, playerRoomId)
    })
    
    // level and modifier inc/dec
    // Player
    socket.on(E.PLAYER_LEVEL_INC, () => {
        if (!playerObj){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        playerObj.lastInteractedTime = Date.now()
        playerObj.level++
        rooms[playerRoomId][connId] = playerObj
        socket.emit(E.PLAYER_UPDATE, {"playerObj": JSON.stringify(playerObj)})
        emitAllPlayersUpdate(io, rooms, playerRoomId)
    })

    socket.on(E.PLAYER_LEVEL_DEC, () => {
        if (!playerObj){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        playerObj.lastInteractedTime = Date.now()
        playerObj.level = Math.max(playerObj.level - 1, 1)
        rooms[playerRoomId][connId] = playerObj
        socket.emit(E.PLAYER_UPDATE, {"playerObj": JSON.stringify(playerObj)})
        emitAllPlayersUpdate(io, rooms, playerRoomId)
    })

    socket.on(E.PLAYER_GEAR_INC, () => {
        if (!playerObj){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        playerObj.lastInteractedTime = Date.now()
        playerObj.gearBonus++
        rooms[playerRoomId][connId] = playerObj
        socket.emit(E.PLAYER_UPDATE, {"playerObj": JSON.stringify(playerObj)})
        emitAllPlayersUpdate(io, rooms, playerRoomId)
    })

    socket.on(E.PLAYER_GEAR_DEC, () => {
        if (!playerObj){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        playerObj.lastInteractedTime = Date.now()
        playerObj.gearBonus = playerObj.gearBonus - 1
        rooms[playerRoomId][connId] = playerObj
        socket.emit(E.PLAYER_UPDATE, {"playerObj": JSON.stringify(playerObj)})
        emitAllPlayersUpdate(io, rooms, playerRoomId)
    })

    // Combat
    socket.on(E.COMBAT_PARTY_MOD_INC, () => {
        if (!playerObj){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        playerObj.lastInteractedTime = Date.now()
        playerObj.combat.partyModifier++
        rooms[playerRoomId][connId] = playerObj
        socket.emit(E.PLAYER_UPDATE, {"playerObj": JSON.stringify(playerObj)})
    })
    socket.on(E.COMBAT_PARTY_MOD_DEC, () => {
        if (!playerObj){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        playerObj.lastInteractedTime = Date.now()
        playerObj.combat.partyModifier = playerObj.combat.partyModifier - 1
        rooms[playerRoomId][connId] = playerObj
        socket.emit(E.PLAYER_UPDATE, {"playerObj": JSON.stringify(playerObj)})
    })
    socket.on(E.COMBAT_MONSTER_MOD_INC, () => {
        if (!playerObj){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        playerObj.lastInteractedTime = Date.now()
        playerObj.combat.monsterModifier++
        rooms[playerRoomId][connId] = playerObj
        socket.emit(E.PLAYER_UPDATE, {"playerObj": JSON.stringify(playerObj)})
    })
    socket.on(E.COMBAT_MONSTER_MOD_DEC, () => {
        if (!playerObj){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        playerObj.lastInteractedTime = Date.now()
        playerObj.combat.monsterModifier = playerObj.combat.monsterModifier - 1
        rooms[playerRoomId][connId] = playerObj
        socket.emit(E.PLAYER_UPDATE, {"playerObj": JSON.stringify(playerObj)})
    })
    // Connected as TV
    socket.on(E.TV_CONNECT, ({roomId}) => {
        playerRoomId = roomId
        socket.join(playerRoomId)
        socket.emit(E.TV_CONNECT, {"allPlayers": JSON.stringify(rooms[playerRoomId]), "roomId": playerRoomId})
    })
    // Reconnect
    socket.on(E.PLAYER_RECONNECT, ({localConnId, roomId}) => {
        console.log("reconnecting...")
        // TODO need to update this to allow clients to basically send their playerObj so smooth reconnection can happen even if stateful server went down
        connId = localConnId
        if (roomId in rooms && connId in rooms[roomId]) {
            playerRoomId = roomId
            playerObj = rooms[playerRoomId][connId]
            playerObj.lastInteractedTime = Date.now()
            socket.join(playerRoomId)
            console.log(`Player reconnecting: ${JSON.stringify(playerObj)}`)
            socket.emit(E.PLAYER_CONNECT, {"playerObj": JSON.stringify(playerObj), "roomId": playerRoomId})
        }
        else {
            // If the room ID the player tried to connect to doesn't exist, or the connId doesnt exist in that room,
            // send room disconnect
            socket.emit(E.DISCONNECT_ROOM)
        }
    })
    socket.on(E.PARTY_UPDATE, () => {
        if (!playerRoomId){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        emitAllPlayersUpdate(io, rooms, playerRoomId)
    })
    // Disconnect from room
    socket.on(E.DISCONNECT_ROOM, () => {
        if (rooms[playerRoomId] != null){
            delete rooms[playerRoomId][connId]
        }
        socket.to(playerRoomId).emit(E.PARTY_UPDATE, {"allPlayers": JSON.stringify(rooms[playerRoomId])})
        socket.leave(playerRoomId)
        playerRoomId = null
        playerObj = null
        socket.emit(E.DISCONNECT_ROOM)
    })
    socket.on(E.SEND_HELP, ({helperConnIds}) => {
        if (!playerObj){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        playerObj.lastInteractedTime = Date.now()
        for (let roomConnId in rooms[playerRoomId]){
            let selectedPlayer = rooms[playerRoomId][roomConnId]
            if (helperConnIds.includes(roomConnId)){
                if (!selectedPlayer.helping.includes(connId)){
                    selectedPlayer.helping.push(connId)
                }
            }
            else {
                selectedPlayer.helping = selectedPlayer.helping.filter(helper => helper !== connId)
            }
            rooms[playerRoomId][roomConnId] = selectedPlayer
        }
        emitAllPlayersUpdate(io, rooms, playerRoomId)
    })
    socket.on(E.RESOLVE_COMBAT, () => {
        if (!playerObj){
            socket.emit(E.DISCONNECT_ROOM)
            return
        }
        playerObj.lastInteractedTime = Date.now()
        playerObj.combat.partyModifier = 0
        playerObj.combat.monsterModifier = 0
        rooms[playerRoomId][connId] = playerObj
        socket.emit(E.PLAYER_UPDATE, {"playerObj": JSON.stringify(playerObj)})
        for (let roomConnId in rooms[playerRoomId]){
            let player = rooms[playerRoomId][roomConnId]
            player.helping = player.helping.filter(helper => helper !== connId)
            rooms[playerRoomId][roomConnId] = player
        }
        emitAllPlayersUpdate(io, rooms, playerRoomId)
    })
    socket.on(E.GET_RULES, async () => {
        if (playerObj){
            playerObj.lastInteractedTime = Date.now()
        }
        const errMsg = getRulesToClient(socket, playerRoomId)
        if (errMsg) {
            socket.emit(E.RULES_ERROR, {"message": errMsg})
        }
    })
    socket.on(E.NEW_RULE, async ({ruleTitle, ruleDesc}) => {
        playerObj.lastInteractedTime = Date.now()
        const response = await DB.collection(RULES_COLLECTION_NAME).add({
            title: ruleTitle,
            description: ruleDesc
        })
        console.log(`New rule added with id: ${response.id}`)
        socket.emit(E.NEW_RULE_SUCCESS)
        const errMsg = getRulesToClient(io, playerRoomId)
        if (errMsg) {
            socket.emit(E.RULES_ERROR, {"message": errMsg})
        }
    })
    socket.on(E.DELETE_RULE, async ({ruleId}) => {
        playerObj.lastInteractedTime = Date.now()
        if (!ruleId) return
        await DB.collection(RULES_COLLECTION_NAME).doc(ruleId).delete()
        console.log(`Rule id ${ruleId} deleted`)
        const errMsg = getRulesToClient(io, playerRoomId)
        if (errMsg) {
            socket.emit(E.RULES_ERROR, {"message": errMsg})
        }
    })
    socket.on(E.UPDATE_RULE, async ({ruleId, title, desc}) => {
        playerObj.lastInteractedTime = Date.now()
        if (!title || !desc) {
            socket.emit(E.RULES_ERROR, {"message": "A rule must have a title and a description"})
            return
        }
        const newRule = {title: title, description: desc}
        await DB.collection(RULES_COLLECTION_NAME).doc(ruleId).set(newRule)
        console.log("Rule updated")
        socket.emit(E.UPDATE_RULE_SUCCESS)
        const errMsg = getRulesToClient(io, playerRoomId)
        if (errMsg) {
            socket.emit(E.RULES_ERROR, {"message": errMsg})
        }
    })
    socket.on(E.DISCONNECTION, ()=>{
        console.log("client has disconnected")
    })
    socket.on(E.CREATE_CARD, async (newCardContent, file, fileName) => {
        const publicUrl = await uploadImage(file, fileName)
        if (!publicUrl) {
            socket.emit(E.CREATE_CARD_FAILURE)
            return
        }
        newCardContent.data.image = publicUrl
        console.log(newCardContent)
        const response = await DB.collection(CUSTOM_CARDS_COLLECTION_NAME).add(newCardContent.data)
        console.log(`New custom card added with id: ${response.id}`)
        socket.emit(E.CREATE_CARD_SUCCESS)
        await getCardsToClient(socket)
    })
    socket.on(E.GET_CARDS, async () => {
        await getCardsToClient(socket)
    })
    socket.on(E.DELETE_CARD, async ({cardId}) => {
        if (!cardId) return
        await DB.collection(CUSTOM_CARDS_COLLECTION_NAME).doc(cardId).delete()
        console.log(`Card id ${cardId} deleted`)
        const errMsg = await getCardsToClient(socket)
    })
    socket.on(E.EDIT_CARD, async (newCardContent, file, fileName) => {
        if (file) {
            const publicUrl = await uploadImage(file, fileName)
            if (!publicUrl) {
                socket.emit(E.CREATE_CARD_FAILURE)
                return
            }
            newCardContent.data.image = publicUrl
            console.log(newCardContent)
        }
        await DB.collection(CUSTOM_CARDS_COLLECTION_NAME).doc(newCardContent.id).set(newCardContent.data)
        console.log("Card updated")
        socket.emit(E.CREATE_CARD_SUCCESS)
        await getCardsToClient(socket)
    })
    socket.onAny(() => {
        LAST_INTERACTED_TIME = Date.now()
        console.log(`Updated last interacted time to ${LAST_INTERACTED_TIME}`)
    })
})

async function uploadImage(file, fileName) {
    console.log(`Image being uploaded: ${fileName}`)
    try {
        const fileRef = storage.bucket(STORAGE_BUCKET).file(fileName)
        await fileRef.save(file)
        await fileRef.makePublic()
        const publicUrl = fileRef.publicUrl()
        console.log(`File uploaded. Public URL: ${publicUrl}`)
        return publicUrl
    } catch (err) {
        console.log(`Something went wrong uploading the file: ${err}`)
        return ""
    }
}


console.log("Socket server booted")
