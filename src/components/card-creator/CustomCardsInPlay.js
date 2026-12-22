import { useState } from 'react';
import { Button, Modal, ModalHeader, ModalBody, ModalFooter } from 'reactstrap';
import '../../customCardsInPlay.css';
import '../../deck-of-cards.css';

export default function CustomCardsInPlay({socket, allCards}) {

    const [isDrawCardModalOpen, setIsDrawCardModalOpen] = useState(false);

    const toggleDrawCardModal = () => setIsDrawCardModalOpen(!isDrawCardModalOpen);

    const [isDrawButtonDisabled, setIsDrawButtonDisabled] = useState(false)

    return (
        <>
            <Modal 
                isOpen={isDrawCardModalOpen} 
                toggle={toggleDrawCardModal} 
                className="munchkinModal"
            >
                <ModalHeader toggle={toggleDrawCardModal}>Draw custom card</ModalHeader>
                <ModalBody style={{ height: "50vh" }}>
                    hello world
                </ModalBody>
                <ModalFooter className="d-flex justify-content-center">
                    <Button className="munchkinButton" disabled={isDrawButtonDisabled}>~ Draw ~</Button>
                </ModalFooter>
            </Modal>
            <div className="sticky-bottom-right">
                <Button className="munchkinButton" onClick={toggleDrawCardModal}>Draw Custom Card</Button>
            </div>
        </>
    );
};
