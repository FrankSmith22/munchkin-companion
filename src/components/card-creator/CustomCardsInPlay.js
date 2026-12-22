import { useState } from 'react';
import { Button, Modal, ModalHeader, ModalBody, ModalFooter } from 'reactstrap';
import cardShufflingAnimation from '../../res/card_shuffling_loading.gif'
import { EVENTS as E } from '../../app/events.mjs';
import CardCreatorListItem from "./CardCreatorListItem";

export default function CustomCardsInPlay({socket, allCards}) {

    const [isDrawCardModalOpen, setIsDrawCardModalOpen] = useState(false);

    const toggleDrawCardModal = () => setIsDrawCardModalOpen(!isDrawCardModalOpen);

    const [isShuffling, setIsShuffling] = useState(false)

    const [cardBody, setCardBody] = useState("")

    const cardThumbnail = (socket, card) => {
        return (
            <CardCreatorListItem socket={socket} card={card} setSelectedCard={()=>{}} selectedCard={{id: null}}/>
        )
    }

    const drawCard = () => {
        setIsShuffling(true)
        // Draw random card
        const randomCard = allCards[Math.floor((Math.random() * allCards.length))]
        console.log(randomCard)
        setTimeout(() => {
            setIsShuffling(false)
            setCardBody(cardThumbnail(socket, randomCard))
        }, 3000)
    }

    return (
        <>
            <Modal 
                isOpen={isDrawCardModalOpen} 
                toggle={toggleDrawCardModal} 
                className="munchkinModal"
            >
                <ModalHeader toggle={toggleDrawCardModal}>Draw custom card</ModalHeader>
                <ModalBody style={{ height: "50vh" }}>
                    { isShuffling ? <div className="text-center"><span>Choosing random card...</span><img src={cardShufflingAnimation}/></div> : cardBody }
                </ModalBody>
                <ModalFooter className="d-flex justify-content-center">
                    <Button className="munchkinButton" onClick={drawCard} disabled={isShuffling}>~ Draw ~</Button>
                </ModalFooter>
            </Modal>
            <div className="sticky-bottom-right">
                <Button className="munchkinButton" onClick={toggleDrawCardModal}>Draw Custom Card</Button>
            </div>
        </>
    );
};
